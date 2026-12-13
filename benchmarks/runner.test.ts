import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, copyFileSync } from "node:fs";
import { root, plan, cases } from "./pilot.ts";
import { measure, grade } from "./grade.ts";
import { median } from "./report.ts";

test("two counterbalanced pairs per case", () => {
  assert.equal(plan.length, 12);
  for (const task of Object.keys(cases)) {
    const [a, b, c, d] = plan.filter((r) => r.task === task);
    assert.notEqual(a.model, b.model);
    assert.equal(a.model, d.model);
    assert.equal(b.model, c.model);
  }
  assert.equal(median([3, 5, 1, 7]), 4);
});
test("cache and reasoning counted once, missing data fails closed", () => {
  const events = [
    { type: "thread.started", thread_id: "abc" },
    {
      type: "turn.completed",
      usage: {
        input_tokens: 1000,
        cached_input_tokens: 400,
        output_tokens: 100,
        reasoning_output_tokens: 70,
      },
    },
  ];
  const json = events.map((e) => JSON.stringify(e)).join("\n");
  assert.equal(measure(json, plan[0]).credits, 0.056);
  assert.equal(measure(json, plan[1]).credits, 0.224);
  assert.throws(() => measure("{}", plan[0]));
  assert.throws(() => measure(json.replace("400", "2000"), plan[0]));
});
for (const task of Object.keys(cases))
  test(task + " baseline misses hidden assertions", () => {
    const dir = mkdtempSync(join(tmpdir(), "baseline-"));
    try {
      copyFileSync(join(root, "fixtures", task + ".ts"), join(dir, "index.ts"));
      const result = grade(dir, task);
      assert.ok(result.typecheck);
      assert.ok(result.core < 4);
      assert.ok(result.edge < 3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
