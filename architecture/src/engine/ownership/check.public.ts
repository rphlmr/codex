import type {
  BoundaryIssue,
  Conventions,
  Evidence,
  Forward,
  ImportContext,
  Issue,
  ModuleConventions,
  Review,
} from "../model/contract.ts";
import type { ModuleCheck } from "./contract.ts";

function checkLoads({ facts, conventions }: ModuleCheck) {
  const issues: Issue[] = [];
  const reviews: Review[] = [];
  if (!facts.computed.length) {
    return { issues, reviews };
  }

  const requested = conventions.reviewDynamicImports?.filter(({ file }) => file === facts.file);
  const calls = Map.groupBy(facts.computed, (site) => site.kind);

  for (const { kind, ...site } of facts.computed) {
    const request = requested?.find((item) => item.kind === kind);
    if (kind && request && calls.get(kind)?.length === 1) {
      reviews.push({
        ...site,
        code: "dynamic_import",
        kind,
        reason: request.reason,
        message: `The target of ${kind}() is unknown. Verify it at runtime. ${request.reason}`,
      });
    } else {
      issues.push({
        ...site,
        code: "dynamic_import",
        message: request
          ? `Multiple computed ${kind}() calls in this file. Only a single call can be reviewed. Use literal module specifiers.`
          : "Use a literal module specifier so the dependency can be checked.",
      });
    }
  }

  return { issues, reviews };
}

function permitted(forward: Forward, grants: NonNullable<ModuleConventions["allowReexports"]>) {
  const { dependency, exported, member } = forward;

  return (
    exported !== null &&
    exported === member.name &&
    member.phase === "runtime" &&
    (dependency.resolution === "source" || dependency.resolution === "package_export") &&
    grants.some(({ from, members }) => from === dependency.target && members.includes(exported))
  );
}

/** Check entry definitions at their own site even when there are no callers. */
export function checkModule(input: ModuleCheck & { readonly evidence?: Evidence }) {
  const { source, facts, conventions } = input;
  const { issues, reviews } = checkLoads(input);

  if (source.role !== "entry") {
    return { issues, reviews };
  }

  const grants =
    conventions.allowReexports?.filter(({ entry }) =>
      typeof entry === "string" ? entry === source.file : entry(Object.freeze({ ...source })),
    ) ?? [];

  for (const alias of facts.aliases) {
    const { kind, file, line, column } = alias;
    if (kind === "type" && conventions.publicTypeAliases !== "forbid") {
      continue;
    }

    const bindings =
      kind === "named" ? alias.bindings.filter((item) => !permitted(item, grants)) : alias.bindings;

    if (kind === "named" && alias.bindings.length && !bindings?.length) {
      continue;
    }

    const site = { file, line, column };
    let issue: Issue;
    if (kind === "type") {
      issue = {
        ...site,
        code: "public_type_alias",
        message: "Share one public contract or import the original public type directly.",
      };
    } else if (kind === "list") {
      issue = {
        ...site,
        code: "public_list",
        message: "Export each public declaration at its definition.",
      };
    } else {
      issue = {
        ...site,
        code: "public_forward",
        message:
          "Define the public API at its entry. Import the original contract directly when it is public.",
      };
    }

    issues.push(issue);
    if (bindings?.length) {
      input.evidence?.aliases.set(issue, bindings);
    }
  }

  return { issues, reviews };
}

/** Report the first broken boundary on an edge, retaining the actual resolved path. */
export function checkImport(
  context: ImportContext,
  allowWiring: Conventions["allowWiring"],
): BoundaryIssue | null {
  const { from, to, dependency } = context;
  const { file, line, column, target, specifier, resolution } = dependency;
  const site = { file, line, column, ...(target ? { target } : {}) };

  if (resolution === "missing") {
    return {
      ...site,
      code: "unresolved_import",
      message: `Cannot resolve ${specifier}. Check its path or tsconfig.`,
    };
  }

  if (resolution === "outside") {
    return {
      ...site,
      code: "outside_project",
      message: `${specifier} resolves outside the scanned sources (${target}).`,
    };
  }

  if (resolution === "undeclared") {
    return {
      ...site,
      code: "package_boundary",
      message: `Declare a package export for ${specifier}.`,
    };
  }

  if (!to) {
    return null;
  }

  if (
    from.usage !== "tool" &&
    from.role !== "support" &&
    (to.role === "support" || to.role === "test")
  ) {
    return {
      ...site,
      code: "test_import",
      message: `Production code cannot depend on test code in ${to.file}.`,
    };
  }

  if (to.role === "test") {
    return null;
  }

  if (
    from.workspace !== null &&
    to.workspace !== null &&
    to.workspace !== from.workspace &&
    resolution !== "package_export"
  ) {
    return {
      ...site,
      code: "package_boundary",
      message: `Use a declared package export to reach ${to.file}.`,
    };
  }

  const entersComposition = to.composition !== null && from.composition !== to.composition;
  const canWire =
    from.composition !== null && to.composition === null && from.workspace === to.workspace;
  const approved = (entersComposition || canWire) && allowWiring?.(context) === true;

  if (entersComposition && !approved) {
    return {
      ...site,
      code: "composition_import",
      message: `Inject the dependency from ${to.composition}. Only an approved bootstrap may import its entry.`,
    };
  }

  // A startup directory may be nested inside the very feature it wires.
  const requiresEntry =
    entersComposition || (to.owner !== null && (canWire || from.owner !== to.owner));

  if (
    requiresEntry &&
    to.role !== "entry" &&
    resolution !== "package_export" &&
    !(canWire && approved)
  ) {
    const owner = to.owner ?? to.composition;
    const guidance = canWire
      ? "Authorize this exact import at the composition root."
      : "Import the public contract and inject the implementation.";

    return {
      ...site,
      code: "private_import",
      target: to.file,
      remedy: canWire ? "allow_wiring" : "use_contract",
      message: `${to.file} is private to ${owner}. ${guidance}`,
    };
  }

  return null;
}
