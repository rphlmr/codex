import { hash } from "node:crypto";

import type {
  CyclicImport,
  Evidence,
  ExportBinding,
  Issue,
  Report,
  Selection,
} from "../engine/model/contract.ts";
import type { Entry, Observation } from "./contract.ts";
import { getPublicListIssue, getSubjectKey } from "../engine/model/contract.ts";

function getCycleEntry(link: CyclicImport): Entry {
  const { file, target, phase, code, start, end, via } = link;

  if (code === "file_cycle") {
    return { code, file, target, phase };
  }

  return { code, file, target, phase, from: start, to: end, ...(via && { via }) };
}

function getMembers(selections: readonly Selection[]) {
  const unique = new Map<string, readonly [string | null, Selection["phase"]]>();

  for (const { name, phase } of selections) {
    const member = [name, phase] as const;
    unique.set(JSON.stringify(member), member);
  }

  return [...unique]
    .toSorted(([a], [b]) => (a < b ? -1 : a === b ? 0 : 1))
    .map(([, member]) => member);
}

function getFinding({
  issue,
  binding,
  selection,
  evidence,
}: {
  issue: Exclude<Issue, { code: "file_cycle" | "owner_cycle" }>;
  binding?: ExportBinding;
  selection?: Selection;
  evidence: Evidence;
}): Entry {
  const { file, code } = issue;
  const dependency = binding?.dependency ?? evidence.imports.get(issue);
  const subject = binding
    ? hash("sha256", JSON.stringify([binding.exported, binding.member.name, binding.member.phase]))
    : evidence.subjects.get(getSubjectKey(issue, code));
  const output = dependency && evidence.outputs.get(dependency);
  const target = output ?? issue.target ?? binding?.dependency?.target;
  const boundary = "boundary" in issue ? issue.boundary : undefined;
  const remedy =
    issue.code === "private_import"
      ? issue.remedy
      : boundary?.code === "private_import"
        ? boundary.remedy
        : undefined;
  const members = selection ? [selection] : code === "policy" ? dependency?.selections : undefined;
  const generated = (value: string) =>
    output && (value === "unresolved_import" || value === "outside_project");

  return {
    code: generated(code) ? "generated_import" : code,
    file,
    ...("ruleId" in issue && issue.ruleId && { ruleId: issue.ruleId }),
    ...(target && { target }),
    ...(dependency && {
      dependency: {
        specifier: dependency.specifier,
        phase: dependency.phase,
        ...(dependency.target && dependency.target !== target && { target: dependency.target }),
        ...(members && { members: getMembers(members) }),
      },
    }),
    ...(boundary && { boundary: generated(boundary.code) ? "generated_import" : boundary.code }),
    ...(remedy && { remedy }),
    ...(subject && { subject }),
  };
}

/** Join the current locations to stable subjects. One cycle witness can stand for many imports. */
export function collectObservations(report: Report, evidence: Evidence): Observation[] {
  const observations: Observation[] = [];

  for (const issue of report.issues) {
    if (issue.route) {
      continue;
    }

    const { file, line, column } = issue;
    const site = { file, line, column, issue };
    const bindings = evidence.aliases.get(issue);
    const dependency = evidence.imports.get(issue);
    const matches =
      dependency && issue.code === "restricted_import" && evidence.restricted.get(dependency);

    // One import statement can have distinct type and runtime edges, or several forbidden members.
    if (bindings?.length) {
      for (const binding of bindings) {
        const diagnostic = binding.dependency ? issue : getPublicListIssue(site);
        observations.push({
          ...site,
          issue: diagnostic,
          binding: binding.exported ?? "*",
          entry: getFinding({ issue: diagnostic, evidence, binding }),
        });
      }
    } else if (matches && matches.length) {
      for (const { selection, issue: restriction } of matches) {
        observations.push({
          ...site,
          issue: restriction,
          binding: selection.name ?? "*",
          entry: getFinding({ issue: restriction, evidence, selection }),
        });
      }
    } else {
      observations.push({ ...site, entry: getFinding({ issue, evidence }) });
    }
  }

  for (const edge of evidence.cycles) {
    const { file, line, column } = edge;
    observations.push({ file, line, column, entry: getCycleEntry(edge) });
  }

  return observations;
}
