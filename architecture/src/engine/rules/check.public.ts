import type {
  BoundaryIssue,
  Evidence,
  ImportContext,
  Issue,
  Phase,
  ProjectGraph,
  Review,
  Selection,
  Source,
} from "../model/contract.ts";
import type {
  GlobalRule,
  ImportRule,
  RegistryRule,
  Rules,
  Signature,
  SyntaxFacts,
  SyntaxRequest,
} from "./contract.ts";

function getGlobalKeyFilter(globals: readonly GlobalRule[]) {
  const keys = new Set<string>();
  const predicates: ((name: string) => boolean)[] = [];

  for (const { names } of globals) {
    if (typeof names === "function") {
      predicates.push(names);
      continue;
    }

    for (const name of names) {
      keys.add(name.slice(name.lastIndexOf(".") + 1));
    }
  }

  return function matchesKey(key: string) {
    return keys.has(key) || predicates.some((matches) => matches(key));
  };
}

/** Request only the syntax needed for this file. Import and path policies need no syntax pass. */
export function getSyntaxRequest(source: Source, rules: Rules): SyntaxRequest | undefined {
  const globals = rules.globals?.filter((rule) => !rule.from || rule.from(source)) ?? [];
  const markers = rules.explicitMembers ?? [];
  const comments = rules.noLintDisable === true;
  const maxParameters = rules.maxParameters === false ? undefined : rules.maxParameters;

  if (!globals.length && !markers.length && !comments && maxParameters === undefined) {
    return undefined;
  }

  return {
    globalKey: globals.length ? getGlobalKeyFilter(globals) : null,
    markers,
    comments,
    maxParameters,
  };
}

function matchesMember(selection: Selection, rule: Pick<ImportRule, "members" | "phase">) {
  return (
    (!rule.phase || rule.phase === selection.phase) &&
    (selection.name === null || rule.members?.includes(selection.name) === true)
  );
}

function matchesImport({
  rule,
  context,
  phase,
}: {
  readonly rule: ImportRule | RegistryRule;
  readonly context: ImportContext;
  readonly phase: Phase | undefined;
}) {
  const { from, dependency } = context;

  if (rule.from && !rule.from(from)) {
    return false;
  }

  const matches =
    typeof rule.target === "string"
      ? rule.target === dependency.target || rule.target === dependency.specifier
      : rule.target(context);

  if (!matches) {
    return false;
  }

  const { members } = rule;

  if (!members) {
    return !phase || phase === dependency.phase;
  }

  const requested = phase ? { members, phase } : { members };

  return dependency.selections.some((selection) => matchesMember(selection, requested));
}

/** A precise import restriction explains one edge. The original boundary remains available as evidence. */
export function checkRestriction({
  context,
  rules,
  boundary,
  evidence,
}: {
  readonly evidence?: Evidence | undefined;
  readonly context: ImportContext;
  readonly rules: readonly ImportRule[];
  readonly boundary: BoundaryIssue | null;
}): Issue | null {
  const { dependency } = context;
  const { file, line, column, target, specifier } = dependency;
  function diagnostic(rule: ImportRule) {
    const message = typeof rule.message === "string" ? rule.message : rule.message(context);
    return {
      file,
      line,
      column,
      code: "restricted_import" as const,
      ...(rule.ruleId ? { ruleId: rule.ruleId } : {}),
      message: `${message} Found ${specifier}`,
      ...(target ? { target } : {}),
      ...(boundary ? { boundary } : {}),
    };
  }

  // Strict output explains the edge once. The baseline tracks precedence per binding.
  type Diagnostic = ReturnType<typeof diagnostic>;
  let first: Diagnostic | undefined;
  const bindings = new Map<Selection, Diagnostic>();
  for (const rule of rules) {
    if (!matchesImport({ rule, context, phase: rule.phase })) {
      continue;
    }
    if (!evidence || !rule.members) {
      if (first) {
        break;
      }
      return diagnostic(rule);
    }
    const selected = dependency.selections.filter(
      (selection) => !bindings.has(selection) && matchesMember(selection, rule),
    );
    if (!selected.length) {
      continue;
    }
    const issue = diagnostic(rule);
    first ??= issue;
    evidence.imports.set(issue, dependency);
    for (const selection of selected) {
      bindings.set(selection, issue);
    }
    if (bindings.size === dependency.selections.length) {
      break;
    }
  }
  if (first && evidence) {
    evidence.restricted.set(
      dependency,
      Array.from(bindings, ([selection, issue]) => ({ selection, issue })),
    );
  }
  return first ?? boundary;
}

/** A registration is required once per declaring file. Type imports cannot load a runtime declaration. */
export function checkRegistries(
  graph: ProjectGraph & { readonly evidence?: Evidence },
  rules: readonly RegistryRule[],
) {
  const issues: Issue[] = [];

  for (const rule of rules) {
    const registry = graph.modules.get(rule.registry);

    if (!registry && rule.when === "registry-exists") {
      continue;
    }

    const loaded = new Set(
      registry?.dependencies
        .filter((dependency) => dependency.phase === "runtime")
        .map((dependency) => dependency.target),
    );

    for (const [file, module] of graph.modules) {
      if (
        file === rule.registry ||
        loaded.has(file) ||
        (!graph.selected.has(file) && !graph.selected.has(rule.registry))
      ) {
        continue;
      }

      const from = graph.sources.get(file);

      if (!from) {
        continue;
      }

      const declaration = module.dependencies.find((dependency) => {
        const to = dependency.target ? (graph.sources.get(dependency.target) ?? null) : null;

        return matchesImport({
          rule,
          context: Object.freeze({ from, dependency, to }),
          phase: "runtime",
        });
      });

      if (declaration) {
        const issue: Issue = {
          file,
          line: declaration.line,
          column: declaration.column,
          code: "missing_registration",
          ...(rule.ruleId ? { ruleId: rule.ruleId } : {}),
          target: rule.registry,
          message: rule.message ?? `Add a runtime import of ${file} to ${rule.registry}.`,
        };
        issues.push(issue);
        graph.evidence?.imports.set(issue, declaration);
      }
    }
  }

  return issues;
}

const proxyTraps = new Set([
  "apply",
  "construct",
  "defineProperty",
  "deleteProperty",
  "get",
  "getOwnPropertyDescriptor",
  "getPrototypeOf",
  "has",
  "isExtensible",
  "ownKeys",
  "preventExtensions",
  "set",
  "setPrototypeOf",
]);

function requiresReview(signature: Signature, rules: Rules) {
  const { context, interfaceName, options } = signature;

  if (context !== "local" || (interfaceName && rules.reviewInterface?.(interfaceName))) {
    return true;
  }

  if (!options) {
    return false;
  }

  const { constructorName, module, argument, property } = options;

  if ((module === "node:stream" || module === "stream") && argument === 0) {
    return (
      (constructorName === "Writable" && property === "write") ||
      (constructorName === "Transform" && property === "transform")
    );
  }

  return (
    module === null && constructorName === "Proxy" && argument === 1 && proxyTraps.has(property)
  );
}

function isConventionalPath(file: string, strict: boolean) {
  // Routing frameworks use brackets, dollar signs, groups and pathless layout segments.
  const kebab = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
  const route = /^(?:\[\[?(?:\.\.\.)?[\w-]+\]\]?|\([\w-]+\)|[$_][\w$.-]*)(?:\.[a-z0-9]+)*$/;

  return file.split("/").every((part) => kebab.test(part) || (!strict && route.test(part)));
}

/** Check only the selected source. Its imports and registration are checked independently on the graph. */
export function checkSource({
  source,
  rules,
  syntax,
  evidence,
}: {
  readonly source: Source;
  readonly rules: Rules;
  readonly syntax: SyntaxFacts | undefined;
  readonly evidence?: Evidence;
}) {
  const issues: Issue[] = [];
  const reviews: Review[] = [];
  const start = { file: source.file, line: 1, column: 1 };

  const { kebabCase } = rules;
  const checkPath = typeof kebabCase === "function" ? kebabCase(source) : kebabCase;

  if (evidence?.coding) {
    const { coding } = evidence;
    if (checkPath) coding.kebabCasePaths++;
    if (rules.noLintDisable) coding.noLintDisable++;
    if (typeof rules.maxParameters === "number") coding.maxParameters++;
    if (rules.explicitMembers?.length) coding.explicitMembers++;
  }

  if (checkPath && !isConventionalPath(source.file, kebabCase === "strict")) {
    issues.push({ ...start, code: "source_path", message: "Use kebab-case in the source path." });
  }

  if (source.role === "entry") {
    const rule = rules.privateEntries?.find((item) => item.from(source));

    if (rule) {
      issues.push({
        ...start,
        code: "private_entry",
        ...(rule.ruleId ? { ruleId: rule.ruleId } : {}),
        message: rule.message,
      });
    }
  }

  if (!syntax) {
    return { issues, reviews };
  }

  for (const site of syntax.comments) {
    issues.push({
      ...site,
      code: "lint_disable",
      message: "Fix the lint finding instead of disabling it in production source.",
    });
  }

  for (const { name, ...site } of syntax.fields) {
    if (!name || !/^[a-z][A-Za-z0-9]*$/.test(name)) {
      issues.push({
        ...site,
        code: "explicit_members",
        message:
          "Declare each member directly with a lower camel case name. Spreads and computed keys can hide duplicates.",
      });
    }
  }

  for (const { name, ...site } of syntax.globals) {
    const rule = rules.globals?.find(
      (item) =>
        (!item.from || item.from(source)) &&
        (typeof item.names === "function"
          ? !name.includes(".") && item.names(name)
          : item.names.includes(name)),
    );

    if (rule) {
      const message = typeof rule.message === "function" ? rule.message(name) : rule.message;
      issues.push({
        ...site,
        code: "restricted_global",
        ...(rule.ruleId ? { ruleId: rule.ruleId } : {}),
        message:
          message ?? `Inject ${name} through a port instead of reading it from the global object.`,
      });
    }
  }

  for (const signature of syntax.signatures) {
    const { file, line, column, name, count } = signature;

    if (typeof rules.maxParameters !== "number" || count <= rules.maxParameters) {
      continue;
    }

    const description = `${name} takes ${count} parameter${count === 1 ? "" : "s"}.`;

    if (requiresReview(signature, rules)) {
      reviews.push({
        file,
        line,
        column,
        code: "max_parameters",
        message: `${description} Confirm the caller requires this signature.`,
      });
    } else {
      issues.push({
        file,
        line,
        column,
        code: "max_parameters",
        message: `${description} Use an object with named properties.`,
      });
    }
  }

  return { issues, reviews };
}
