import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  existsSync,
  globSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { read, root, type Run } from "./pilot.ts";

export function measure(jsonl: string, run: Run) {
  const events = jsonl
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const turns = events.filter((e) => e.type === "turn.completed");
  const id = events.find((e) => e.type === "thread.started")?.thread_id;
  if (
    !/^[a-f0-9-]+$/i.test(id ?? "") ||
    turns.length !== 1 ||
    events.some((e) => e.type === "turn.failed")
  )
    throw Error("Expected one completed turn and a thread ID");
  const usage = turns[0].usage;
  const {
    input_tokens: input,
    cached_input_tokens: cached,
    output_tokens: output,
    reasoning_output_tokens: reasoning,
  } = usage;
  if (
    ![input, cached, output].every((v) => Number.isSafeInteger(v) && v >= 0) ||
    cached > input
  )
    throw Error("Invalid token usage");
  const [a, b, c] = run.rates;
  const credits = ((input - cached) * a + cached * b + output * c) / 1e6;
  const items = events
    .filter((e) => e.type === "item.completed")
    .map((e) => e.item);
  if (items.some((i) => i.type.includes("collab")))
    throw Error("Delegation detected");
  const commands = items.filter((i) => i.type === "command_execution");
  return {
    id,
    input,
    cached,
    output,
    reasoning: reasoning ?? null,
    credits,
    commands: commands.length,
    failedCommands: commands.filter((i) => i.exit_code !== 0).length,
    tools: items.filter((i) =>
      [
        "command_execution",
        "file_change",
        "web_search",
        "mcp_tool_call",
        "dynamic_tool_call",
      ].includes(i.type),
    ).length,
  };
}

export function checkProfile(id: string, run: Run) {
  const home = process.env.CODEX_HOME || join(homedir(), ".codex");
  const traces = globSync(
    join(home, "sessions", "*", "*", "*", "*" + id + ".jsonl"),
  );
  if (traces.length !== 1) return false;
  const contexts = read(traces[0])
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((e) => e.type === "turn_context")
    .map((e) => e.payload);
  return (
    contexts.length > 0 &&
    contexts.every(
      (p) =>
        p.model === run.model &&
        (p.effort ?? p.collaboration_mode?.settings?.reasoning_effort) ===
          run.effort,
    )
  );
}

export function grade(dir: string, task: string) {
  const cwd = mkdtempSync(join(tmpdir(), "codex-grade-"));
  try {
    const source = join(dir, "index.ts");
    if (existsSync(source)) copyFileSync(source, join(cwd, "index.ts"));
    const run = (args: string[], log: string) => {
      const proc = spawnSync(process.execPath, args, {
        cwd,
        timeout: 15000,
        killSignal: "SIGKILL",
        encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: cwd },
      });
      const text =
        (proc.stdout ?? "") + (proc.stderr ?? "") + (proc.error?.message ?? "");
      writeFileSync(join(dir, log), text);
      return { ok: proc.status === 0, text };
    };
    const tests = (file: string, log: string) =>
      run(
        [
          "--permission",
          "--allow-fs-read=" + cwd,
          "--test",
          "--test-isolation=none",
          "--test-reporter=tap",
          file,
        ],
        log,
      );
    const typecheck = run(
      [
        join(root, "node_modules/typescript/bin/tsc"),
        "--strict",
        "--noEmit",
        "--target",
        "es2024",
        "--module",
        "nodenext",
        "--noUnusedLocals",
        "--noUnusedParameters",
        "--erasableSyntaxOnly",
        "index.ts",
      ],
      "tsc.log",
    ).ok;
    const own = join(dir, "index.test.mjs");
    let regression = false;
    if (existsSync(own)) {
      copyFileSync(own, join(cwd, "index.test.mjs"));
      const result = tests("index.test.mjs", "own.log");
      regression = result.ok && /^# pass [1-9]/m.test(result.text);
    }
    copyFileSync(join(root, "graders", task + ".mjs"), join(cwd, "hidden.mjs"));
    const hidden = tests("hidden.mjs", "hidden.log");
    const passed = (group: string) =>
      Array.from(
        hidden.text.matchAll(new RegExp("^ok \\d+ - " + group + " ", "gm")),
      ).length;
    const core = passed("core"),
      edge = passed("edge");
    const score = core * 10 + (edge * 20) / 3;
    return {
      typecheck,
      regression,
      core,
      edge,
      score,
      accepted:
        hidden.ok && core === 4 && edge === 3 && regression && typecheck,
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
