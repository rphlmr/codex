import { it, expect } from "vitest";
import {
  getResultSql,
  buildRunTimeline,
  filterTimeline,
} from "./apps/drizzle-run/src/ui/run-timeline";
const sql = (sequence: number, line = 3) => ({
  kind: "sql",
  event: { sequence, line, phase: "run", kind: "executed", source: "run.ts" },
});
const result = (ids?: number[]) => ({
  kind: "result",
  values: [],
  line: 7,
  source: "run.ts",
  statementSequences: ids,
});
const a = sql(1),
  b = sql(2, 7),
  c = sql(3);
it("links across windows in execution order", () => {
  const r = result([3, 1]);
  expect(getResultSql([a, result(), b, c, r], r)).toEqual({
    statements: [a.event, c.event],
    preceding: false,
  });
});
it("does not partially match or look ahead", () => {
  const r = result([1, 3]);
  expect(getResultSql([a, b, r, c], r)).toEqual({
    statements: [b.event],
    preceding: false,
  });
});
it("retains explicit links in timeline", () => {
  const payload = { label: "A", values: [], statementSequences: [2] };
  expect(
    buildRunTimeline({
      events: [{ sequence: 3, type: "display", payload }],
      displays: [payload],
      value: { type: "undefined" },
      diagnostics: [],
      cleanupErrors: [],
    }),
  ).toContainEqual(
    expect.objectContaining({ kind: "result", statementSequences: [2] }),
  );
});
it("does not borrow a singleton", () => {
  const r = result();
  expect(getResultSql([a, result(), r], r)).toEqual({
    statements: [],
    preceding: false,
  });
});
it("keeps a partial explicit link off the grouped card", () => {
  const r = { ...result([1]), label: "Only one" };
  const rows = filterTimeline([a, c, r], "story");
  expect(rows.map((x) => x.kind)).toEqual(["query", "result"]);
});
it("does not collapse ambiguous context", () => {
  const r = { ...result(), label: "Maybe" };
  expect(filterTimeline([a, c, r], "story").map((x) => x.kind)).toEqual([
    "query",
    "result",
  ]);
});
