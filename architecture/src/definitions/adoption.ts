import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import type { Discovery, Entry } from "../adoption/contract.ts";
import type { Dependency, Report } from "../engine/model/contract.ts";
import type { SourceEdit } from "../engine/project/contract.ts";
import { compareBaseline } from "../adoption/compare.public.ts";
import { SourceFileSchema } from "./contract.ts";

const RuleIdSchema = z.string().regex(/\S/);
const EdgeSchema = z.strictObject({
  target: SourceFileSchema,
  phase: z.enum(["runtime", "type"]),
});
const ImportSchema = z.union([
  EdgeSchema.extend({ code: z.literal("restricted_import"), ruleId: RuleIdSchema }),
  EdgeSchema.extend({
    code: z.enum([
      "file_cycle",
      "owner_cycle",
      "private_import",
      "composition_import",
      "package_boundary",
      "test_import",
    ]),
  }),
]);
const SourceSchema = z.union([
  z.strictObject({ code: z.enum(["lint_disable", "max_parameters", "explicit_members"]) }),
  z.strictObject({ code: z.literal("restricted_global"), ruleId: RuleIdSchema }),
]);
const CheckSchema = z.union([
  z.strictObject({ allow: EdgeSchema }),
  z.strictObject({ reject: z.union([ImportSchema, SourceSchema]) }),
]);
const EditSchema = z.strictObject({
  name: z.string().trim().min(1).exactOptional(),
  file: SourceFileSchema,
});
const ChangeSchema = z.union([
  EditSchema.extend({ append: z.string().regex(/\S/), expect: CheckSchema }),
  EditSchema.extend({
    replace: z.tuple([z.string().min(1), z.string()]).readonly(),
    expect: z.union([
      CheckSchema,
      z.strictObject({ repair: ImportSchema, resolvesTo: EdgeSchema }),
      z.strictObject({ repair: SourceSchema }),
    ]),
  }),
]);

export const AdoptionSchema = z.strictObject({
  name: z.string().trim().min(1),
  root: z.string().min(1).exactOptional(),
  cases: z
    .array(ChangeSchema)
    .min(1, "Provide at least one adoption case. Check your app inventory.")
    .readonly(),
});

type Change = z.output<typeof ChangeSchema>;
type Finding = z.output<typeof ImportSchema | typeof SourceSchema>;
type Edge = z.output<typeof EdgeSchema>;

/** Require one literal occurrence. Overlapping matches are ambiguous and $ sequences stay literal. */
export function sourceEdit(change: Change): SourceEdit {
  const { file } = change;
  return {
    file,
    apply(source) {
      if ("append" in change) {
        return `${source}\n${change.append}\n`;
      }

      const [from, to] = change.replace;
      const start = source.indexOf(from);
      if (from === to || start < 0 || source.indexOf(from, start + 1) !== -1) {
        throw new Error(
          `Expected one unique replacement in ${file}. Update the case if the code changed.`,
        );
      }

      return source.slice(0, start) + to + source.slice(start + from.length);
    },
  };
}

function imports(report: Report, file: string) {
  return report.dependencies.filter((edge) => edge.file === file);
}

function importKey({ specifier, phase, resolution, target, selections }: Dependency) {
  return JSON.stringify([specifier, phase, resolution, target, selections]);
}

/** Compare occurrences so an unrelated edit cannot borrow an existing resolution. */
function addedImports(before: readonly Dependency[], after: readonly Dependency[]) {
  const remaining = Map.groupBy(before, importKey);
  return after.filter((edge) => !remaining.get(importKey(edge))?.pop());
}

function checkImport(edges: readonly Dependency[], expected: Edge) {
  const [edge] = edges;
  if (
    !edge ||
    edges.length !== 1 ||
    edge.target !== expected.target ||
    edge.phase !== expected.phase ||
    (edge.resolution !== "source" && edge.resolution !== "package_export")
  ) {
    const seen = edges.map(
      ({ specifier, phase, resolution, target }) =>
        `${specifier} [${phase}/${resolution}] → ${target ?? "no target"}`,
    );
    assert.fail(
      `Expected one changed ${expected.phase} import to ${expected.target}. Found ${seen.join(", ") || "none"}. Check --trace-imports.`,
    );
  }

  return edge.specifier;
}

function matches(
  entry: Entry,
  expected: { file: string; finding: Finding; specifier?: string | undefined },
) {
  const { finding, file, specifier } = expected;
  if (entry.file !== file || entry.code !== finding.code) {
    return false;
  }

  if (entry.code === "file_cycle" || entry.code === "owner_cycle") {
    return "target" in finding && entry.target === finding.target && entry.phase === finding.phase;
  }

  if (entry.boundary || entry.ruleId !== ("ruleId" in finding ? finding.ruleId : undefined)) {
    return false;
  }

  return "target" in finding
    ? (entry.dependency?.target ?? entry.target) === finding.target &&
        entry.dependency?.phase === finding.phase &&
        entry.dependency.specifier === specifier
    : !entry.dependency;
}

function expectedFinding(finding: Finding, specifier: string | undefined) {
  const rule = "ruleId" in finding ? ` ${finding.ruleId}` : "";
  const edge =
    "target" in finding
      ? ` on ${finding.phase} import ${JSON.stringify(specifier)} → ${finding.target}`
      : "";
  return `[${finding.code}${rule}]${edge}`;
}

function summarize(entries: readonly Entry[]) {
  return (
    entries
      .slice(0, 3)
      .map((entry) => {
        const rule = "ruleId" in entry && entry.ruleId ? ` ${entry.ruleId}` : "";
        const boundary = "boundary" in entry && entry.boundary ? ` with ${entry.boundary}` : "";
        return `[${entry.code}${rule}${boundary}] ${entry.file}${entry.target ? ` → ${entry.target}` : ""}`;
      })
      .join(", ") || "none"
  );
}

/** A shorter import or a deleted directive can shift an unrelated review. Keep its multiplicity. */
function reviewSubjects(report: Report) {
  return report.reviews
    .map(({ line: _line, column: _column, ...subject }) => JSON.stringify(subject))
    .toSorted();
}

/** Every change starts from the same unmodified checkout. No saved baseline participates. */
export function checkChange({
  change: { file, expect },
  before,
  after,
}: {
  change: Change;
  before: Discovery;
  after: Discovery;
}) {
  assert.ok(
    isDeepStrictEqual(after.report.sources, before.report.sources),
    "The project inventory or layout changed during the test.",
  );
  assert.ok(
    isDeepStrictEqual(reviewSubjects(after.report), reviewSubjects(before.report)),
    "Unexpected change to manual reviews.",
  );
  const original = imports(before.report, file);
  const edited = imports(after.report, file);
  const result = compareBaseline({ current: after, baseline: before.baseline });
  const added = result.added.map(({ entry }) => entry);

  if ("allow" in expect) {
    checkImport(addedImports(original, edited), expect.allow);
    assert.equal(
      result.status,
      "clean",
      `Expected no change in debt. Added ${summarize(added)}. Retired ${summarize(result.retired)}.`,
    );
    return;
  }

  if ("reject" in expect) {
    const finding = expect.reject;
    const specifier =
      "target" in finding ? checkImport(addedImports(original, edited), finding) : undefined;
    assert.ok(
      added.some((entry) => matches(entry, { file, finding, specifier })),
      `Expected a new ${expectedFinding(finding, specifier)} in ${file}. Added ${summarize(added)}. Check the policy for this file in project.ts.`,
    );
    return;
  }

  const finding = expect.repair;
  const specifier =
    "target" in finding ? checkImport(addedImports(edited, original), finding) : undefined;
  if ("resolvesTo" in expect) {
    checkImport(addedImports(original, edited), expect.resolvesTo);
  }

  const retired = result.retired.find((entry) => matches(entry, { file, finding, specifier }));
  assert.ok(
    retired,
    `Expected to retire ${expectedFinding(finding, specifier)} in ${file}. Retired ${summarize(result.retired)}.`,
  );
  assert.equal(
    result.status,
    "stale",
    `The repair introduced ${summarize(added)}. Check ownership and the new target.`,
  );

  const restored = compareBaseline({ current: before, baseline: after.baseline });
  assert.equal(
    restored.status,
    "regression",
    "Restoring the original source must fail against the reduced baseline.",
  );
  assert.ok(
    restored.added.some(({ entry }) => isDeepStrictEqual(entry, retired)),
    "Expected the repaired occurrence to return.",
  );
}
