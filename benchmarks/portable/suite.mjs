import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  realpathSync,
  copyFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { root } from "../pilot.ts";
import { cases } from "./cases.mjs";

export function temporary(fn) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "portable-")));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export function put(dir, file, data) {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), data);
}
export function git(cwd, ...args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}
export const allowed = (c) =>
  c.test ? ["index.ts", "candidate.test.mjs"] : ["answer.md"];
export function prepare(dir, c) {
  put(dir, "package.json", '{"type":"module","private":true}');
  if (c.test) put(dir, "index.ts", c.starter);
  else put(dir, "source.md", c.source);
  const task = c.test
    ? "Edit index.ts and add candidate.test.mjs. Use strict TypeScript, preserve exports and import ./index.ts from tests using node:test and node:assert/strict. Run node --test candidate.test.mjs. No dependencies."
    : "Read source.md and write only answer.md.";
  put(
    dir,
    "TASK.md",
    c.brief +
      "\n" +
      task +
      " Work only in this offline snapshot. English only. No external files, installs, history, commits or delegation. Do not identify your model.",
  );
}

function execute(dir, log, label, args) {
  const r = spawnSync(process.execPath, args, {
    cwd: dir,
    timeout: 30000,
    encoding: "utf8",
    env: { HOME: dir, PATH: process.env.PATH, CI: "true" },
  });
  if (r.error) throw r.error;
  if (log) put(log, label + ".log", r.stdout + r.stderr);
  return { ok: r.status === 0, output: r.stdout };
}
function test(dir, log, name) {
  const r = execute(dir, log, name, [
    "--permission",
    "--allow-fs-read=" + dir,
    "--test",
    "--test-isolation=none",
    "--test-reporter=tap",
    name + ".test.mjs",
  ]);
  return r.ok && /^# pass [1-9]/m.test(r.output);
}
function hidden(dir, c, log) {
  put(
    dir,
    "hidden.test.mjs",
    `import test from "node:test"
import assert from "node:assert/strict"
import * as api from "./index.ts"
test("${c.key}",{timeout:3000},async()=>{
${c.test}
})`,
  );
  return test(dir, log, "hidden");
}
function types(dir, log) {
  return execute(dir, log, "types", [
    join(root, "node_modules/typescript/bin/tsc"),
    "--strict",
    "--noEmit",
    "--target",
    "es2024",
    "--module",
    "nodenext",
    "--erasableSyntaxOnly",
    "--skipLibCheck",
    "index.ts",
  ]).ok;
}
export function checks(dir, c, log) {
  if (!c.test) return {};
  const own = test(dir, log, "candidate");
  return temporary((clean) => {
    prepare(clean, c);
    copyFileSync(join(dir, "index.ts"), join(clean, "index.ts"));
    return { own, types: types(clean, log), hidden: hidden(clean, c, log) };
  });
}
export function validate() {
  assert.equal(new Set(cases.map((c) => c.key)).size, 12);
  for (const c of cases)
    temporary((dir) => {
      prepare(dir, c);
      if (!c.test) {
        assert(c.source.trim());
        return;
      }
      assert(!hidden(dir, c), c.key + " starter unexpectedly passed");
      put(dir, "index.ts", c.reference);
      assert(types(dir) && hidden(dir, c), c.key + " reference failed");
      console.log(c.key, "starter rejected, reference accepted");
    });
}
export function pairedPlan(previous, profiles) {
  const plan = cases.flatMap((c) => {
    const entries = previous.schedule
      .filter((r) => r.task === c.key)
      .map((r, prior) => ({ ...r, prior }))
      .filter((r) =>
        profiles.some((p) => p.model === r.model && p.effort === r.effort),
      );
    assert.equal(entries.length, 2);
    assert.equal(new Set(entries.map((r) => r.model)).size, 2);
    return entries.reverse().map((r) => {
      assert.deepEqual(
        r.rates,
        profiles.find((p) => p.model === r.model).rates,
      );
      return { ...r, round: 2 };
    });
  });
  assert.equal(plan.length, 24);
  return plan;
}
