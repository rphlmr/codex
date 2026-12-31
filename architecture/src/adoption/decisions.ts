import type { Evidence, Report, Source } from "../engine/model/contract.ts";
import type { Decision, RuntimeGroup } from "./contract.ts";

function isProductionSource(source: Source | undefined): source is Source {
  return source?.usage === "production" && (source.role === "entry" || source.role === "internal");
}

function runtimeExamples(sources: readonly Source[]): Decision | undefined {
  const candidates = new Map<string, { clients: string[]; servers: string[] }>();
  const groups: RuntimeGroup[] = [];

  for (const { file, workspace, owner } of sources) {
    if (owner === null) {
      continue;
    }

    const side = /\.(client|server)\.(?:[cm]?[jt]s|[jt]sx)$/.exec(file)?.[1];
    if (side !== "client" && side !== "server") {
      continue;
    }

    const key = JSON.stringify([workspace, owner]);
    const group = candidates.get(key) ?? { clients: [], servers: [] };
    candidates.set(key, group);
    const files = side === "client" ? group.clients : group.servers;
    const firstOnSide = files.length === 0;
    files.push(file);

    if (firstOnSide && group.clients.length && group.servers.length) {
      groups.push({ workspace, owner, ...group });
    }
  }

  const first = groups[0];
  const client = first?.clients[0];
  const server = first?.servers[0];
  if (!first || !client || !server) {
    return undefined;
  }

  return {
    topic: "runtime",
    client,
    server,
    owner: first.owner,
    groups,
    question: "Can client code load server code within one owner?",
    check:
      "Test each app by alias and relative path, then try import type. See examples/runtime.ts and testAdoption.",
  };
}

/** Report observed candidates without running policy callbacks on hypothetical imports. */
export function getDecisions({
  report,
  evidence,
  sources,
}: {
  readonly report: Report;
  readonly evidence: Evidence;
  readonly sources: ReadonlyMap<string, Source>;
}): readonly Decision[] {
  const decisions: Decision[] = [];
  const files = report.sources.filter(isProductionSource);
  const conflict = report.issues.find(
    (issue) =>
      issue.code === "private_import" &&
      isProductionSource(sources.get(issue.file)) &&
      isProductionSource(sources.get(issue.target)),
  );
  const source =
    (conflict?.target && sources.get(conflict.target)) ??
    files.find(({ role }) => role === "entry") ??
    files.find(({ owner }) => owner !== null) ??
    files[0];

  if (source) {
    const remedy = conflict?.code === "private_import" ? conflict.remedy : null;
    const wiring = remedy === "allow_wiring";
    decisions.push({
      topic: "ownership",
      source,
      consumer: conflict?.file ?? null,
      remedy,
      question: wiring
        ? "Should this startup file create this service?"
        : "Does this file have the right owner and visibility?",
      check: wiring
        ? "Test this pair and a neighboring caller before setting allowWiring. See examples/wiring.test.ts."
        : "Use --explain and testLayout to compare an entry with its private neighbor.",
    });
  }

  for (const { file, line, column, phase, specifier, resolution, target } of report.dependencies) {
    if (
      (resolution !== "source" && resolution !== "package_export") ||
      /^(?:[./]|[A-Za-z]:)/.test(specifier) ||
      target === null ||
      !isProductionSource(sources.get(file)) ||
      !isProductionSource(sources.get(target))
    ) {
      continue;
    }

    decisions.push({
      topic: "resolution",
      dependency: { file, line, column, phase, specifier, resolution, target },
      question: "Is this the intended target?",
      check: "Inspect --trace-imports and pin the resolution in testLayout.",
    });
    break;
  }

  const runtime = runtimeExamples(files);
  if (runtime) {
    decisions.push(runtime);
  }

  if (evidence.discovery && evidence.coding) {
    const { uncheckedLint, firstUnchecked } = evidence.discovery;
    const reported = report.issues.filter(({ code }) => code === "lint_disable").length;
    decisions.push({
      topic: "lint",
      directives: reported + uncheckedLint,
      unchecked: uncheckedLint,
      firstUnchecked,
      question: "Who blocks new lint suppressions?",
      check:
        evidence.coding.noLintDisable < report.selected.length
          ? "Verify the exact lint diagnostic in CI or enable coding.noLintDisable. Test duplicate and changed directives."
          : "Test duplicate and changed directives before changing coding.noLintDisable.",
    });
  }

  return decisions;
}
