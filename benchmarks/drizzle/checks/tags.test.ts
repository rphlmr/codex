import { it, expect } from "vitest";
import { parseRuntimeWorkerMessage as parse } from "./packages/runtime/src/browser/protocol.ts";
import { classifyStatement as role } from "./packages/runtime/src/transactions/transactions.ts";
const sql = (commandTags: string[]) => ({
  kind: "event",
  type: "sql",
  payload: {
    sequence: 1,
    phase: "run",
    origin: "drizzle",
    kind: "executed",
    sql: "select 1",
    parameters: [],
    outcome: "succeeded",
    commandTags,
  },
});
it("accepts boundary", () =>
  expect(() => parse(sql(["A".repeat(128), "INSERT 0 42"]))).not.toThrow());
it.each(["1", "a", "A".repeat(129), " UPDATE", "X_1", ""])(
  "rejects malformed tag %s",
  (tag) => expect(() => parse(sql([tag]))).toThrow(),
);
it("bounds count", () =>
  expect(() => parse(sql(Array(10001).fill("UPDATE")))).toThrow());
it("uses whole verbs", () => {
  expect(role("select 1", ["SELECT 1", "INSERT 0 3"])).toBe("write");
  expect(role("select 1", ["INSERTED 1"])).toBe("read");
  expect(role("commit", ["UPDATE 2"])).toBe("commit");
});
it("accepts exactly ten thousand tags", () =>
  expect(() => parse(sql(Array(10000).fill("SELECT 1")))).not.toThrow());
