import type { Checker } from "typescript/sync";
import * as ts from "typescript/ast";

import type { Location } from "../model/contract.ts";
import type { Signature } from "../rules/contract.ts";

function getName(node: ts.SignatureDeclaration) {
  if ("name" in node && node.name && ts.isIdentifier(node.name)) {
    return node.name.text;
  }

  const parent = node.parent;

  if (
    (ts.isTypeAliasDeclaration(parent) ||
      ts.isVariableDeclaration(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isPropertySignatureDeclaration(parent) ||
      ts.isPropertyDeclaration(parent)) &&
    ts.isIdentifier(parent.name)
  ) {
    return parent.name.text;
  }

  return ts.isConstructorDeclaration(node) ? "constructor" : "callback";
}

function getInterface(node: ts.SignatureDeclaration) {
  if (ts.isFunctionTypeNode(node)) {
    for (let cursor = node.parent; !ts.isSourceFile(cursor); cursor = cursor.parent) {
      if (ts.isInterfaceDeclaration(cursor)) {
        return cursor.name.text;
      }
    }
  }

  return null;
}

function isIndexed(type: ts.TypeNode) {
  return (
    ts.isIndexedAccessTypeNode(type) ||
    (ts.isTypeReferenceNode(type) &&
      ts.isIdentifier(type.typeName) &&
      type.typeName.text === "NonNullable" &&
      type.typeArguments?.[0] &&
      ts.isIndexedAccessTypeNode(type.typeArguments[0]))
  );
}

function getSignatureContext(node: ts.SignatureDeclaration): Signature["context"] {
  const parent = node.parent;

  if (
    (ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
    parent.arguments?.some((item) => item === node)
  ) {
    return "callback";
  }

  if (
    ts.isMethodDeclaration(node) &&
    node.parameters.some((parameter) => parameter.modifiers?.some(ts.isDecorator))
  ) {
    return "decorated";
  }

  if (
    ts.isVariableDeclaration(parent) &&
    parent.initializer === node &&
    parent.type &&
    (ts.isTypeQueryNode(parent.type) || isIndexed(parent.type))
  ) {
    return "annotated";
  }

  if (ts.isFunctionTypeNode(node) && node.parameters.length === 3) {
    const type = node.parameters[2]?.type;

    if (
      type &&
      ts.isTypeReferenceNode(type) &&
      ts.isIdentifier(type.typeName) &&
      type.typeName.text === "TypedPropertyDescriptor"
    ) {
      return "descriptor";
    }
  }

  return "local";
}

function getOptions(node: ts.SignatureDeclaration, checker: Checker): Signature["options"] {
  const field = ts.isPropertyAssignment(node.parent) ? node.parent : node;
  const object = field.parent;

  if (
    !ts.isObjectLiteralExpression(object) ||
    !ts.isNewExpression(object.parent) ||
    !("name" in field) ||
    !field.name ||
    !(ts.isIdentifier(field.name) || ts.isStringLiteralLikeNode(field.name))
  ) {
    return null;
  }

  const argument = object.parent.arguments?.indexOf(object) ?? -1;
  const callee = object.parent.expression;

  if (argument < 0 || !ts.isIdentifier(callee)) {
    return null;
  }

  const symbol = checker.getSymbolAtLocation(callee);
  const local = symbol?.declarations.find((item) => !/\.d\.[cm]?ts$/.test(item.path));

  if (!local) {
    return { constructorName: callee.text, module: null, argument, property: field.name.text };
  }

  const binding = ts.isImportSpecifier.Handle(local) ? local.resolve() : undefined;

  if (!binding || binding.isTypeOnly) {
    return null;
  }

  const clause = binding.parent.parent;
  const statement = clause.parent;

  if (
    !ts.isImportClause(clause) ||
    clause.phaseModifier === ts.SyntaxKind.TypeKeyword ||
    !ts.isImportDeclaration(statement) ||
    !ts.isStringLiteralLikeNode(statement.moduleSpecifier)
  ) {
    return null;
  }

  return {
    constructorName: (binding.propertyName ?? binding.name).text,
    module: statement.moduleSpecifier.text,
    argument,
    property: field.name.text,
  };
}

/** Preserve the immediate caller and the actual imported constructor, including renamed imports. */
export function readSignature({
  node,
  checker,
  locate,
}: {
  readonly node: ts.SignatureDeclaration;
  readonly checker: Checker;
  readonly locate: (node: ts.Node) => Location;
}): Signature {
  const count = node.parameters.filter(
    (parameter) => !ts.isIdentifier(parameter.name) || parameter.name.text !== "this",
  ).length;

  return {
    ...locate(node),
    count,
    name: getName(node),
    interfaceName: getInterface(node),
    context: getSignatureContext(node),
    options: getOptions(node, checker),
  };
}
