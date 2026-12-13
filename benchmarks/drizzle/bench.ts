import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  rmSync,
  lstatSync,
  writeFileSync,
} from "node:fs";
import { profiles, read, invoke, type Run } from "../pilot.ts";
import { measure, checkProfile } from "../grade.ts";
import { git, tasks, setup, hidden, type Task } from "./cases.ts";
export const models = [...profiles, { ...profiles[1], effort: "medium" }];
export const schedule = [1, 2].flatMap((round) =>
  tasks.flatMap((task, i) =>
    [0, 1, 2].map((n) => ({
      ...models[(i + (round === 1 ? n : 2 - n)) % 3],
      round,
      task: task.name,
    })),
  ),
);
export function temporary<T>(fn: (dir: string) => T) {
  const dir = mkdtempSync(join(tmpdir(), "dr-bench-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function check(dir: string, cmd: string, args: string[], log?: string) {
  const out = spawnSync("node_modules/.bin/" + cmd, args, {
    cwd: dir,
    encoding: "utf8",
    timeout: 90000,
    maxBuffer: 16 * 1024 * 1024,
    env: { PATH: process.env.PATH, HOME: dir, CI: "true", NO_COLOR: "1" },
  });
  if (log) writeFileSync(log, (out.stdout ?? "") + (out.stderr ?? ""));
  if (out.error || out.signal)
    throw Error(out.error?.message ?? "Check interrupted");
  return out.status === 0;
}
function suite(dir: string, files: string[], log?: string) {
  const ok = check(
    dir,
    "vitest",
    ["run", ...files, "--reporter=json", "--outputFile=checks.json"],
    log,
  );
  if (!existsSync(join(dir, "checks.json")))
    throw Error("Vitest report missing: " + log);
  const json = read(join(dir, "checks.json"));
  if (log) writeFileSync(log + ".json", json);
  const data = JSON.parse(json);
  rmSync(join(dir, "checks.json"));
  return {
    ok:
      ok &&
      data.numTotalTests > 0 &&
      data.numPassedTests === data.numTotalTests,
    passed: data.numPassedTests as number,
    total: data.numTotalTests as number,
  };
}
export const counts: Record<string, number> = {
  timeline: 50,
  tags: 45,
  publish: 8,
};
export function preflight() {
  for (const t of tasks)
    for (const fixed of [false, true])
      temporary((dir) => {
        setup(dir, t, fixed);
        hidden(dir, t);
        const s = suite(dir, ["hidden.test.ts", ...t.tests]);
        const typed = check(dir, "tsc", []);
        console.log(t.name, fixed ? "reference" : "baseline", s, typed);
        if (!typed || s.ok !== fixed || s.total !== counts[t.name])
          throw Error("Invalid control for " + t.name);
      });
}
export function grade(dir: string, t: Task, out: string) {
  const allowed = [...t.files, "candidate.test.ts"];
  git(dir, "add", "-A", "-f", "--", ".", ":(exclude)node_modules");
  const changed = git(dir, "diff", "--cached", "--name-only", "HEAD")
    .trim()
    .split("\n");
  const scope =
    changed.every((f) => allowed.includes(f)) &&
    changed.includes("candidate.test.ts");
  writeFileSync(
    join(out, "changes.patch"),
    git(dir, "diff", "--cached", "HEAD"),
  );
  return temporary((clean) => {
    setup(clean, t);
    for (const file of allowed) {
      const path = join(dir, file);
      if (existsSync(path) && lstatSync(path).isFile())
        copyFileSync(path, join(clean, file));
      else rmSync(join(clean, file), { force: true });
    }
    const typed = check(clean, "tsc", [], join(out, "tsc.log"));
    hidden(clean, t);
    const tests = suite(
      clean,
      ["hidden.test.ts", ...t.tests],
      join(out, "hidden.log"),
    );
    const own =
      existsSync(join(clean, "candidate.test.ts")) &&
      suite(clean, ["candidate.test.ts"], join(out, "tests.log")).ok;
    return {
      scope,
      typed,
      tests,
      own,
      accepted:
        scope && typed && own && tests.ok && tests.total === counts[t.name],
    };
  });
}
export function attempt(run: Run, out: string) {
  const t = tasks.find((t) => t.name === run.task)!;
  return temporary((dir) => {
    setup(dir, t);
    git(dir, "init", "-q");
    git(dir, "add", ".");
    git(
      dir,
      "-c",
      "user.name=Benchmark",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "commit",
      "-qm",
      "Snapshot",
    );
    invoke(run, out, dir, read(join(dir, "TASK.md")));
    const usage = measure(read(join(out, "events.jsonl")), run);
    if (!checkProfile(usage.id, run))
      throw Error("Cannot verify model and reasoning effort for " + usage.id);
    const seconds = JSON.parse(read(join(out, "run.json"))).seconds as number;
    return { ...run, ...grade(dir, t, out), seconds, usage };
  });
}
export type Row = ReturnType<typeof attempt>;
