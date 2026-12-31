import * as ts from "typescript/ast";

import type { ExportBinding, Forward, ModuleFacts } from "../model/contract.ts";
import type { ExportsInput } from "./adapter.ts";
import { createOriginResolver, getNames, getPropertyKey } from "./origins.ts";

function getReexports({
  statement,
  edges,
  resolveOrigin,
}: {
  statement: ts.ExportDeclaration;
  edges: ExportsInput["edges"];
  resolveOrigin: ReturnType<typeof createOriginResolver>;
}): { forwards: Forward[]; locals: ExportBinding[]; direct: boolean } {
  const { exportClause, isTypeOnly } = statement;
  const dependency = edges.get(statement);
  const phase = isTypeOnly ? "type" : "runtime";

  if (!exportClause || ts.isNamespaceExport(exportClause)) {
    const exported = exportClause?.name.text ?? null;

    return {
      forwards: dependency ? [{ exported, dependency, member: { name: null, phase } }] : [],
      direct: false,
      locals: [],
    };
  }

  const forwards: Forward[] = [];
  const locals: ExportBinding[] = [];
  let direct = true;

  for (const specifier of exportClause.elements) {
    const local = specifier.propertyName ?? specifier.name;
    const edge = specifier.isTypeOnly ? (edges.get(exportClause) ?? dependency) : dependency;
    const binding: ReturnType<typeof resolveOrigin> = edge
      ? { dependency: edge, member: { name: local.text, phase }, directImport: true }
      : resolveOrigin(local, specifier.isTypeOnly ? "type" : phase);

    // Keep every edge for cycles, even if a single local item disqualifies this list.
    if (!binding?.directImport) {
      direct = false;
    }

    if (binding) {
      forwards.push({
        exported: specifier.name.text,
        dependency: binding.dependency,
        member: {
          name: binding.member.name,
          phase: isTypeOnly || specifier.isTypeOnly ? "type" : binding.member.phase,
        },
      });
    } else {
      locals.push({
        exported: specifier.name.text,
        member: { name: local.text, phase: specifier.isTypeOnly ? "type" : phase },
      });
    }
  }

  return { forwards, locals, direct };
}

function getAccess(node: ts.Expression) {
  if (ts.isPropertyAccessExpression(node)) {
    return { base: node.expression, key: node.name.text };
  }

  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLikeNode(node.argumentExpression)) {
    return { base: node.expression, key: node.argumentExpression.text };
  }

  return null;
}

function isModuleExports(node: ts.Expression) {
  const access = getAccess(node);

  return access?.key === "exports" && ts.isIdentifier(access.base) && access.base.text === "module";
}

function getCommonJsName(node: ts.Expression): string | null {
  if (isModuleExports(node)) {
    return "default";
  }

  const access = getAccess(node);

  if (!access) {
    return null;
  }

  const { base, key } = access;

  return (ts.isIdentifier(base) && base.text === "exports") || isModuleExports(base) ? key : null;
}

function getObjectLiteral(expression: ts.Expression) {
  let value = expression;

  while (
    ts.isParenthesizedExpression(value) ||
    ts.isAsExpression(value) ||
    ts.isTypeAssertion(value) ||
    ts.isSatisfiesExpression(value) ||
    ts.isNonNullExpression(value)
  ) {
    value = value.expression;
  }

  return ts.isObjectLiteralExpression(value) ? value : null;
}

/** A CommonJS object literal defines named exports, including shorthand properties. */
function getCommonJsMembers(value: ts.ObjectLiteralExpression) {
  const members = new Map<string, ts.Expression | null>();
  const spreads: ts.Expression[] = [];

  for (const property of value.properties) {
    if (ts.isSpreadAssignment(property)) {
      spreads.push(property.expression);
      continue;
    }

    const key = property.name ? getPropertyKey(property.name) : null;

    if (key === null) {
      continue;
    }

    if (ts.isPropertyAssignment(property)) {
      members.set(key, property.initializer);
    } else if (ts.isShorthandPropertyAssignment(property) && ts.isIdentifier(property.name)) {
      members.set(key, property.name);
    } else {
      members.set(key, null);
    }
  }

  return { members, spreads };
}

/** Keep forwarding chains separate from locally defined symbols, which mask wildcard exports. */
export function readExports(input: ExportsInput) {
  const { source, locate, edges } = input;
  const resolveOrigin = createOriginResolver(input);
  const declarations = new Set<string>();
  const forwards: Forward[] = [];
  const aliases: ModuleFacts["aliases"][number][] = [];

  function recordAssignment(
    statement: ts.Statement,
    assignment: { name: string; expression: ts.Expression },
  ) {
    const origin = resolveOrigin(assignment.expression, "runtime");
    declarations.add(assignment.name);

    if (origin) {
      const binding = { exported: assignment.name, ...origin };
      aliases.push({ ...locate(statement), kind: "value", bindings: [binding] });
      forwards.push(binding);
    }
  }

  function recordCommonJsObject(statement: ts.Statement, value: ts.ObjectLiteralExpression) {
    const { members, spreads } = getCommonJsMembers(value);
    const before = forwards.length;
    declarations.add("default");

    for (const [exported, expression] of members) {
      const origin = expression && resolveOrigin(expression, "runtime");
      declarations.add(exported);

      if (origin) {
        forwards.push({ exported, ...origin });
      }
    }

    for (const spread of spreads) {
      const origin = resolveOrigin(spread, "runtime");

      if (origin) {
        forwards.push({ exported: null, ...origin });
      }
    }

    if (forwards.length !== before) {
      aliases.push({ ...locate(statement), kind: "value", bindings: forwards.slice(before) });
    }
  }

  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      const {
        forwards: exports,
        locals,
        direct,
      } = getReexports({ statement, edges, resolveOrigin });

      if (!clause || !ts.isNamedExports(clause) || clause.elements.length) {
        const site = locate(statement);
        aliases.push(
          direct
            ? { ...site, kind: "named", bindings: exports }
            : {
                ...site,
                kind: exports.length ? "value" : "list",
                bindings: [...exports, ...locals],
              },
        );
      }

      if (clause && ts.isNamedExports(clause)) {
        for (const specifier of clause.elements) {
          declarations.add(specifier.name.text);
        }
      }

      forwards.push(...exports);
      continue;
    }

    if (ts.isExportAssignment(statement)) {
      const object = statement.isExportEquals && getObjectLiteral(statement.expression);

      if (object) {
        recordCommonJsObject(statement, object);
      } else {
        recordAssignment(statement, { name: "default", expression: statement.expression });
      }

      continue;
    }

    if (
      ts.isExpressionStatement(statement) &&
      ts.isBinaryExpression(statement.expression) &&
      statement.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      const { left, right } = statement.expression;
      const name = getCommonJsName(left);
      const object = isModuleExports(left) && getObjectLiteral(right);

      if (object) {
        recordCommonJsObject(statement, object);
      } else if (name) {
        recordAssignment(statement, { name, expression: right });
      }

      continue;
    }

    if (
      !statement.getModifiers()?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      continue;
    }

    if (ts.isVariableStatement(statement)) {
      const before = forwards.length;

      for (const item of statement.declarationList.declarations) {
        const origin = item.initializer && resolveOrigin(item.initializer, "runtime");

        for (const exported of getNames(item.name)) {
          declarations.add(exported);

          if (origin) {
            forwards.push({ exported, ...origin });
          }
        }
      }

      if (forwards.length !== before) {
        aliases.push({ ...locate(statement), kind: "value", bindings: forwards.slice(before) });
      }
    } else if (
      ts.isTypeAliasDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) ||
      ts.isFunctionDeclaration(statement) ||
      ts.isClassDeclaration(statement) ||
      ts.isEnumDeclaration(statement) ||
      ts.isModuleDeclaration(statement) ||
      ts.isImportEqualsDeclaration(statement)
    ) {
      if (statement.name) {
        declarations.add(statement.name.text);
      }

      if (ts.isImportEqualsDeclaration(statement)) {
        aliases.push({ ...locate(statement), kind: "value" });
      }

      if (ts.isTypeAliasDeclaration(statement)) {
        const origin = resolveOrigin(statement.type, "type");

        if (origin) {
          const binding: Forward = {
            exported: statement.name.text,
            dependency: origin.dependency,
            member: { name: origin.member.name, phase: "type" },
          };
          forwards.push(binding);
          if (origin.typeUsage === "alias") {
            aliases.push({ ...locate(statement), kind: "type", bindings: [binding] });
          }
        }
      }
    }
  }

  return { declarations, forwards, aliases };
}
