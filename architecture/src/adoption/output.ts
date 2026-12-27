import type { Issue } from "../engine/model/contract.ts";
import type { Comparison, Decision, Discovery, Entry, Observation } from "./contract.ts";
import { baselineFile } from "./service.ts";

function describeEntry(entry: Entry) {
  const label = "ruleId" in entry && entry.ruleId ? entry.ruleId : entry.code;
  const target =
    "dependency" in entry ? (entry.dependency?.specifier ?? entry.target) : entry.target;

  return `[${label}] ${entry.file}${target ? ` → ${target}` : ""}`;
}

function describeNew(
  { file, line, column, entry, issue, binding }: Observation,
  messages: ReadonlyMap<Issue, string>,
) {
  const location = `${file}:${line}:${column}`;

  if (issue) {
    const rule = "ruleId" in issue && issue.ruleId ? ` ${issue.ruleId}` : "";

    const member = binding ? `${binding} → ` : "";
    const origin =
      binding && "dependency" in entry && entry.dependency
        ? `${member}${entry.dependency.specifier}  `
        : "";

    return `${location} [new ${issue.code}${rule}] ${origin}${messages.get(issue) ?? issue.message}`;
  }

  const owners = entry.code === "owner_cycle" ? ` (${entry.from} → ${entry.to})` : "";

  return `${location} [new ${entry.code}] Cyclic import to ${entry.target}${owners}.`;
}

function count(value: number, unit: string) {
  return `${value} ${unit}${value === 1 ? "" : "s"}`;
}

function totals({ report }: Discovery) {
  return `${count(report.issues.length, "strict finding")}, ${count(report.reviews.length, "review")}.`;
}

function paths(files: readonly string[]) {
  const more = files.length > 2 ? ` (+${files.length - 2} in --json)` : "";
  return (
    files
      .slice(0, 2)
      .map((file) => JSON.stringify(file))
      .join(", ") + more
  );
}

function example(decision: Decision) {
  switch (decision.topic) {
    case "ownership": {
      const { file, owner, role } = decision.source;
      const visibility = role === "entry" ? "public entry" : owner ? "private" : "internal";
      const from = decision.consumer ? `${JSON.stringify(decision.consumer)} → ` : "";
      const feature = owner ? `owner ${JSON.stringify(owner)}` : "no feature owner";
      return `${from}${JSON.stringify(file)} (${visibility}, ${feature})`;
    }
    case "resolution": {
      const { file, line, phase, resolution, specifier, target } = decision.dependency;
      return `${JSON.stringify(file)}:${line} [${phase}/${resolution}] ${JSON.stringify(specifier)} → ${JSON.stringify(target)}`;
    }
    case "runtime": {
      const pairs = decision.groups
        .slice(0, 6)
        .map(({ clients, servers }) => `${paths(clients)} and ${paths(servers)}`);
      if (decision.groups.length > pairs.length) {
        pairs.push(`… ${count(decision.groups.length - pairs.length, "more group")} in --json`);
      }
      return pairs.join("\n    ");
    }
    case "lint": {
      const { directives, unchecked, firstUnchecked } = decision;
      if (!directives) {
        return "No comments matched the noLintDisable pattern.";
      }
      const location = firstUnchecked
        ? `, first at ${JSON.stringify(firstUnchecked.file)}:${firstUnchecked.line}`
        : "";
      return `${count(directives, "matching comment")}, ${unchecked} outside noLintDisable${location}`;
    }
  }
}

/** Show decisions before recurring problems, even when the scan has no findings. */
export function describeDiscovery(current: Discovery) {
  const { report, priorities, areas } = current;
  const owners = new Set(areas.flatMap(({ owner }) => (owner === null ? [] : [owner])));
  const workspaces = new Set(
    areas.flatMap(({ workspace }) => (workspace === null ? [] : [workspace])),
  );
  const shared = areas
    .filter(({ owner }) => owner === null)
    .reduce((sum, area) => sum + area.files, 0);
  const lines = [
    `${count(report.selected.length, "file")}, ${count(report.dependencies.length, "import")}, ${count(workspaces.size, "workspace")}, ${count(owners.size, "owner")}.`,
    `${totals(current)} ${count(current.observations.length, "occurrence")} including cyclic imports and individual bindings.`,
  ];

  if (current.coding) {
    const checks = Object.entries(current.coding).map(
      ([name, files]) => `${name} ${files}/${report.selected.length}`,
    );
    lines.push(`Coding checks by file: ${checks.join(", ")}.`);
  }

  if (shared) {
    lines.push(
      `${count(shared, "file")} without a feature owner. Check which are intentionally shared.`,
    );
  }

  if (current.decisions?.length) {
    lines.push("", "Decisions to test in project.ts (see DECISIONS.md)");

    for (const decision of current.decisions) {
      lines.push(`  ${decision.question}`, `    ${example(decision)}`, `    ${decision.check}`);
    }
  }

  if (priorities.length) {
    lines.push("", "Where to start (cycles count participating imports)");

    if (priorities.some(({ code }) => code === "package_boundary")) {
      lines.push(
        "  Keep package.json unchanged during adoption. Adding exports can break existing consumers.",
        "  Check workspace links with --trace-imports. Record reviewed imports in the baseline.",
      );
    }

    for (const group of priorities.slice(0, 8)) {
      const first = group.example;
      lines.push(
        `  ${group.count} × [${group.ruleId ?? group.code}] ${group.subject} in ${count(group.files.length, "file")}`,
        `    ${first.file}:${first.line}  ${group.advice}`,
      );
    }
  }

  lines.push("", "Ownership and public entries");

  for (const area of areas.slice(0, 20)) {
    const label = area.owner ?? `Shared in ${area.workspace || "root"}`;
    const [first, ...others] = area.entries;
    const entry = first
      ? `${first}${others.length ? ` (+${others.length})` : ""}`
      : "no public entry";
    lines.push(
      `  ${label}  ${count(area.files, "file")}, ${count(area.dependencies.length, "other owner")} used, ${entry}`,
    );
  }

  if (areas.length > 20) {
    lines.push(`  … ${count(areas.length - 20, "more group")} in --json`);
  }

  lines.push(
    "",
    priorities.length
      ? "Try a repair with testAdoption before recording existing debt. See ADOPTION.md and use --json for all groups."
      : "After testing your policy, run the strict command without flags in CI. No baseline needed.",
  );

  return lines;
}

/** Show changed occurrences separately from the original count of strict findings. */
export function describeResult({
  mode,
  current,
  messages,
  comparison,
}: {
  readonly mode: "init" | "prune" | "ratchet";
  readonly current: Discovery;
  readonly messages: ReadonlyMap<Issue, string>;
  readonly comparison: Comparison | undefined;
}) {
  const lines = [`${totals(current)} Use --details to list all findings.`];

  if (!comparison) {
    lines.push(
      `Created ${baselineFile} with ${count(current.observations.length, "occurrence")}. Review it before enabling --ratchet.`,
    );
    return lines;
  }

  const { known, added, retired, unapproved, status } = comparison;
  lines.push(
    `Occurrences including cyclic imports: ${known} known, ${added.length} new, ${retired.length} resolved.`,
  );

  for (const addedOccurrence of added) {
    lines.push(describeNew(addedOccurrence, messages));
  }

  for (const entry of unapproved) {
    lines.push(`Unapproved baseline entry ${describeEntry(entry)}`);
  }

  if (status === "stale") {
    lines.push(
      mode === "prune"
        ? `Removed ${count(retired.length, "resolved occurrence")} from ${baselineFile}. Include the file with your fix.`
        : `Run --baseline prune and include ${baselineFile} with your fix.`,
    );
  }

  return lines;
}
