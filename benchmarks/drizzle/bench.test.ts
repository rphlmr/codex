import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { schedule, temporary } from "./bench.ts";
import { tasks } from "./cases.ts";
import { publish, summarize } from "./report.ts";
import { read } from "../pilot.ts";
import { readFileSync } from "node:fs";
const rows = schedule.map((run, i) => ({
  ...run,
  seconds: i + 1,
  accepted: i === 0,
  scope: true,
  typed: true,
  tests: { passed: 3, total: 4, ok: false },
  own: false,
  usage: {
    id: "private-thread",
    credits: 2,
    input: 100,
    cached: 40,
    output: 90,
    reasoning: 30,
    commands: 3,
    failedCommands: 1,
    tools: 4,
  },
}));
test("balanced tasks, order and profiles", () => {
  assert.equal(schedule.length, 18);
  for (const task of tasks) {
    const group = schedule.filter((r) => r.task === task.name);
    const names = group.map((r) => r.model + r.effort);
    assert.equal(new Set(names).size, 3);
    assert.deepEqual(names.slice(0, 3), names.slice(3).reverse());
  }
  for (let pos = 0; pos < 3; pos++) {
    const group = schedule.filter((_, i) => i % 3 === pos);
    assert.equal(new Set(group.map((r) => r.model + r.effort)).size, 3);
  }
});
test("cost includes failures and never invents a cost for zero wins", () => {
  const summary = summarize(rows);
  assert.equal(summary[0].creditsPerSuccess, 12);
  assert.equal(summary[1].creditsPerSuccess, null);
  assert.equal(summary[2].runs, 6);
});
test("shareable output excludes session IDs and refuses partial batches", () =>
  temporary((dir) => {
    assert.throws(() => publish(dir, rows.slice(1), "fake"));
    publish(dir, rows, "fake");
    assert.ok(!read(join(dir, "report.json")).includes("private-thread"));
    assert.equal(read(join(dir, "runs.csv")).trim().split("\n").length, 19);
    const png = readFileSync(join(dir, "twitter.png"));
    assert.equal(png.readUInt32BE(16), 1600);
    assert.equal(png.readUInt32BE(20), 900);
  }));
