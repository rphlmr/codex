import type { Evidence, Report, Source } from "../engine/model/contract.ts";
import type { Area, Discovery, Observation, Priority } from "./contract.ts";
import { BaselineSchema } from "./contract.ts";
import { getDecisions } from "./decisions.ts";
import { collectObservations } from "./observations.ts";

function getAreas(report: Report, sources: ReadonlyMap<string, Source>) {
  const links = Map.groupBy(report.dependencies, (edge) => edge.file);
  const production = report.sources.filter((source) => source.role !== "test");
  const groups = Map.groupBy(production, ({ workspace, owner }) =>
    JSON.stringify([workspace, owner]),
  );
  const areas: Area[] = [];

  for (const members of groups.values()) {
    const first = members[0];

    if (!first) {
      continue;
    }

    const { workspace, owner } = first;
    const dependencies = new Set<string>();
    const entries: string[] = [];
    let imports = 0;

    for (const source of members) {
      if (source.role === "entry") {
        entries.push(source.file);
      }

      for (const link of links.get(source.file) ?? []) {
        const to = link.target && sources.get(link.target)?.owner;
        imports++;

        if (to && to !== owner) {
          dependencies.add(to);
        }
      }
    }

    areas.push({
      workspace,
      owner,
      files: members.length,
      entries,
      imports,
      dependencies: [...dependencies].toSorted(),
    });
  }

  return areas;
}

function describe({ entry, issue }: Observation, from: Source | undefined) {
  const owner = from?.owner ?? from?.workspace ?? "";
  const { code, target, file } = entry;

  if ("ruleId" in entry && entry.ruleId && issue) {
    return { subject: owner || file, advice: issue.message };
  }

  switch (code) {
    case "package_boundary": {
      const specifier = entry.dependency?.specifier;
      const named = specifier && !/^(?:[./#]|[A-Za-z]:)/.test(specifier);

      return {
        subject: named ? specifier : (target ?? file),
        advice: named
          ? "Check the package exports and the entry its consumers use."
          : "Use the declared package entry instead of crossing the workspace by path.",
      };
    }
    case "file_cycle":
      return {
        subject: target,
        advice: "Check whether internal callers can import the defining module directly.",
      };
    case "owner_cycle":
      return {
        subject: entry.to,
        advice: "Move shared contracts out of the features that depend on each other.",
      };
    case "private_import":
      return {
        subject: target ?? file,
        advice:
          entry.remedy === "allow_wiring"
            ? "Check whether this startup import belongs in allowWiring. Keep the approval specific to this pair."
            : "Check ownership, then use a public entry or inject the dependency.",
      };
    case "generated_import":
      return {
        subject: target ?? file,
        advice:
          "This literal points into generated output. Verify the source contract before adopting it.",
      };
    case "public_forward":
    case "public_list":
    case "public_type_alias":
      return { subject: file, advice: "Check which declarations belong at this public entry." };
    case "unresolved_import":
    case "outside_project":
      return {
        subject: entry.dependency?.specifier ?? target ?? file,
        advice: "Check the inventory, installed dependencies and path mappings.",
      };
    case "dynamic_import":
      return {
        subject: file,
        advice: "Prefer literal imports. Review which module each computed call can load.",
      };
    case "ambiguous_owner":
    case "composition_import":
    case "explicit_members":
    case "lint_disable":
    case "max_parameters":
    case "missing_registration":
    case "policy":
    case "private_entry":
    case "restricted_global":
    case "restricted_import":
    case "source_path":
    case "test_import":
      return {
        subject: owner || file,
        advice: issue?.message ?? "Inspect the first occurrence and verify the project rule.",
      };
  }
}

function getPriorities(observations: readonly Observation[], sources: ReadonlyMap<string, Source>) {
  const groups = new Map<
    string,
    { first: Observation; advice: string; subject: string; files: Set<string>; count: number }
  >();

  for (const observation of observations) {
    const { entry, file } = observation;
    const { subject, advice } = describe(observation, sources.get(file));
    // Only startup callers can request a wiring approval for the same private target.
    const remedy = entry.code === "private_import" ? entry.remedy : undefined;
    const key = JSON.stringify([entry.code, subject, "ruleId" in entry && entry.ruleId, remedy]);
    const group = groups.get(key) ?? {
      first: observation,
      advice,
      subject,
      files: new Set<string>(),
      count: 0,
    };
    group.files.add(file);
    group.count++;
    groups.set(key, group);
  }

  return [...groups.values()]
    .map(({ first, advice, subject, files, count }): Priority => {
      const { entry, file, line, column } = first;

      return {
        code: entry.code,
        ...("ruleId" in entry && entry.ruleId && { ruleId: entry.ruleId }),
        subject,
        count,
        files: [...files].toSorted(),
        example: { file, line, column },
        advice,
      };
    })
    .toSorted(
      (a, b) =>
        b.count - a.count ||
        b.files.length - a.files.length ||
        a.subject.localeCompare(b.subject, "en"),
    );
}

/** Summarize the full scan without inferring project permissions or changing its strict findings. */
export function summarizeProject({
  report,
  evidence,
}: {
  readonly report: Report;
  readonly evidence: Evidence;
}): Discovery & Required<Pick<Discovery, "decisions">> {
  const selected = new Set(report.selected);

  if (
    !selected.size ||
    report.sources.some(({ role, file }) => role !== "test" && !selected.has(file))
  ) {
    throw new Error("Cannot record a partial scan. Inspect the whole project.");
  }

  const sources = new Map(report.sources.map((source) => [source.file, source]));
  const observations = collectObservations(report, evidence);
  const baseline = BaselineSchema.parse({
    version: 1,
    entries: observations.map(({ entry }) => entry),
  });

  return {
    report,
    decisions: evidence.discovery ? getDecisions({ report, evidence, sources }) : [],
    areas: getAreas(report, sources),
    priorities: getPriorities(observations, sources),
    observations,
    baseline,
  };
}
