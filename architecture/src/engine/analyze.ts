import type { Evidence, Issue, ProjectGraph, Report, Review, Source } from "./model/contract.ts";
import type { CheckedModule, Policy } from "./rules/contract.ts";
import { checkCycles } from "./cycles/check.public.ts";
import { checkImport, checkModule } from "./ownership/check.public.ts";
import { checkRegistries, checkRestriction, checkSource } from "./rules/check.public.ts";

interface Analysis extends ProjectGraph {
  readonly modules: ReadonlyMap<string, CheckedModule>;
  readonly conventions: Policy;
  readonly evidence?: Evidence;
}

function compareLocations(a: Issue | Review, b: Issue | Review) {
  return (
    a.file.localeCompare(b.file, "en") ||
    a.line - b.line ||
    a.column - b.column ||
    a.code.localeCompare(b.code, "en")
  );
}

/** Evaluate a complete project snapshot without accessing the filesystem. */
export function analyze({ sources, modules, selected, conventions, evidence }: Analysis): Report {
  const capture = evidence ? { evidence } : {};
  const issues: Issue[] = [];
  const reviews: Review[] = [];
  const changedOwners = new Set<string>();

  for (const file of selected) {
    const source = sources.get(file);

    if (source?.role === "entry" && source.owner) {
      changedOwners.add(source.owner);
    }
  }

  function isAffected(source: Source) {
    return selected.has(source.file) || (source.owner !== null && changedOwners.has(source.owner));
  }

  for (const [file, from] of sources) {
    if (from.role === "test") {
      continue;
    }

    const rules = conventions.rulesFor(file);
    const facts = modules.get(file);

    if (!facts) {
      throw new Error(`No dependency information for ${file}.`);
    }

    if (selected.has(file)) {
      const checked = checkModule({
        source: from,
        facts,
        conventions: conventions.moduleChecks,
        ...capture,
      });
      issues.push(...checked.issues);
      reviews.push(...checked.reviews);

      if (rules) {
        const result = checkSource({ source: from, rules, syntax: facts.syntax, ...capture });
        issues.push(...result.issues);
        reviews.push(...result.reviews);
      }
    }

    for (const dependency of facts.dependencies) {
      const to = dependency.target ? (sources.get(dependency.target) ?? null) : null;

      if (!isAffected(from) && !(to && isAffected(to))) {
        continue;
      }

      const context = Object.freeze({ from, to, dependency });
      const boundary = checkImport(context, conventions.allowWiring);
      const issue = rules?.imports
        ? checkRestriction({ context, rules: rules.imports, boundary, evidence })
        : boundary;

      if (issue) {
        issues.push(issue);
        evidence?.imports.set(issue, dependency);
      }

      for (const restrict of conventions.restrictions) {
        const message = restrict(context);

        if (message) {
          const violation: Issue = {
            file,
            line: dependency.line,
            column: dependency.column,
            code: "policy",
            message,
          };
          issues.push(violation);
          evidence?.imports.set(violation, dependency);
        }
      }
    }
  }

  const graph = { sources, modules, selected, ...capture };

  if (conventions.registries) {
    issues.push(...checkRegistries(graph, conventions.registries));
  }

  issues.push(...checkCycles(graph));

  return {
    selected: [...selected],
    sources: [...sources.values()],
    dependencies: [...modules.values()].flatMap((facts) => facts.dependencies),
    issues: issues.toSorted(compareLocations),
    reviews: reviews.toSorted(compareLocations),
  };
}
