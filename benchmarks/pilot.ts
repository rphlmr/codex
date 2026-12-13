import { spawnSync, execFileSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  copyFileSync,
  rmSync,
  existsSync,
  lstatSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const root = import.meta.dirname;
export const read = (path: string) => readFileSync(path, "utf8");
export const cases: Record<string, string> = JSON.parse(
  read(join(root, "cases.json")),
);
export const profiles = [
  { model: "gpt-6.2-sol", effort: "medium", rates: [50, 2.5, 250] },
  { model: "gpt-6.3-astra", effort: "low", rates: [200, 10, 1000] },
];
export const plan = [1, 2].flatMap((round) =>
  Object.keys(cases).flatMap((task, i) => {
    const pair = (round + i) % 2 ? profiles : [...profiles].reverse();
    return pair.map((profile) => ({ task, round, ...profile }));
  }),
);
export type Run = (typeof plan)[number];

export function prompt(task: string) {
  return (
    cases[task] +
    "\nEdit only index.ts and add regression tests in index.test.mjs using node:test and node:assert/strict. Import ./index.ts directly. Node 24, strict TypeScript, no dependencies. Preserve exports. Run node --test index.test.mjs. No commits, external resources or subagents."
  );
}

export function execute(run: Run, dir: string) {
  const work = mkdtempSync(join(tmpdir(), "codex-pilot-"));
  mkdirSync(dir, { recursive: true });
  try {
    copyFileSync(
      join(root, "fixtures", run.task + ".ts"),
      join(work, "index.ts"),
    );
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: work, encoding: "utf8" });
    git("init", "-q");
    git("add", "index.ts");
    git(
      "-c",
      "user.name=Pilot",
      "-c",
      "user.email=pilot@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "commit",
      "-qm",
      "fixture",
    );
    const base = git("rev-parse", "HEAD").trim();
    invoke(run, dir, work, prompt(run.task));
    for (const name of ["index.ts", "index.test.mjs"]) {
      if (existsSync(join(work, name)) && lstatSync(join(work, name)).isFile())
        copyFileSync(join(work, name), join(dir, name));
    }
    git("add", "-A", "-f");
    writeFileSync(join(dir, "diff.patch"), git("diff", "--cached", base));
    writeFileSync(
      join(dir, "changes.txt"),
      git("diff", "--cached", "--numstat", base),
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export function invoke(run: Run, dir: string, work: string, request: string) {
  const args = [
    "--no-daemon",
    "-a",
    "never",
    "exec",
    "--ignore-user-config",
    "--json",
    "-s",
    "workspace-write",
    "-m",
    run.model,
    "-c",
    'model_reasoning_effort="' + run.effort + '"',
    ...[
      "multi_agent",
      "multi_agent_v2",
      "apps",
      "remote_plugin",
      "fast_mode",
      "ultrafast_mode",
    ].flatMap((f) => ["-c", "features." + f + "=false"]),
    "-",
  ];
  const start = performance.now();
  const out = spawnSync("codex", args, {
    cwd: work,
    input: request,
    encoding: "utf8",
    timeout: 600000,
    maxBuffer: 32 * 1024 * 1024,
  });
  const seconds = (performance.now() - start) / 1000;
  writeFileSync(join(dir, "events.jsonl"), out.stdout ?? "");
  writeFileSync(join(dir, "stderr.log"), out.stderr ?? "");
  writeFileSync(
    join(dir, "run.json"),
    JSON.stringify(
      {
        run,
        seconds,
        status: out.status,
        error: out.error?.message,
        args,
        prompt: request,
      },
      null,
      2,
    ),
  );
  if (out.status !== 0) throw Error("Codex failed. Inspect " + dir);
}
