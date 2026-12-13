import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { read, root } from "../pilot.ts";
import { tasks, git, source } from "./cases.ts";
import { attempt, preflight, schedule, type Row } from "./bench.ts";
import { publish, card, summarize } from "./report.ts";

const results = join(root, "results");
const [mode, folder] = process.argv.slice(2);
function ensureSource() {
  if (!existsSync(source)) {
    if (process.env.DRIZZLE_RUN_DIR)
      throw Error("DRIZZLE_RUN_DIR does not exist: " + source);
    console.log(
      "Fetching pinned Drizzle Run sources in the ignored benchmark cache…",
    );
    execFileSync(
      "git",
      [
        "clone",
        "--no-checkout",
        "--single-branch",
        "https://github.com/rphlmr/drizzle-run.git",
        source,
      ],
      { stdio: "inherit" },
    );
  }
  for (const t of tasks) git(source, "rev-parse", "--verify", t.fix + "^");
}
function run() {
  mkdirSync(results, { recursive: true });
  if (mode === "--preview") {
    console.table(
      schedule.map(({ task, round, model, effort }) => ({
        task,
        round,
        model,
        effort,
      })),
    );
    writeFileSync(join(results, "preview.png"), card(summarize([]), true));
    return;
  }
  if (
    !["--check", "--run", "--resume"].includes(mode) ||
    (mode === "--resume" && !folder)
  )
    throw Error("Use --preview, --check, --run or --resume results/<batch>");
  if (Number(process.versions.node.split(".")[0]) !== 24)
    throw Error("Use Node 24");
  ensureSource();
  if (mode === "--check") {
    preflight();
    return;
  }
  const cli = execFileSync("codex", ["--version"], { encoding: "utf8" }).trim();
  const dest =
    mode === "--resume"
      ? resolve(folder)
      : join(
          results,
          "drizzle-" + new Date().toISOString().replaceAll(":", "-"),
        );
  const meta = JSON.stringify(
    {
      cli,
      node: process.version,
      schedule,
      fixes: tasks.map((t) => t.fix),
      revision: git(root, "rev-parse", "HEAD").trim(),
    },
    null,
    2,
  );
  const manifest = join(dest, "manifest.json");
  if (mode === "--resume") {
    if (read(manifest) !== meta)
      throw Error(
        "CLI, Node, git revision or schedule changed. Start a fresh batch.",
      );
  } else {
    preflight();
    mkdirSync(dest);
    writeFileSync(manifest, meta);
  }
  console.log(cli, dest);
  console.log(
    "Resume after interruption: npm run drizzle:resume -- results/" +
      dest.split("/").at(-1),
  );
  const rows: Row[] = [];
  for (const [index, run] of schedule.entries()) {
    const dir = join(dest, String(index + 1).padStart(2, "0"));
    const file = join(dir, "result.json");
    console.log(
      index + 1,
      "/",
      schedule.length,
      run.task,
      run.model,
      run.effort,
    );
    if (existsSync(file)) {
      rows.push(JSON.parse(read(file)));
      continue;
    }
    if (existsSync(dir)) renameSync(dir, dir + "-incomplete-" + Date.now());
    mkdirSync(dir);
    const row = attempt(run, dir);
    writeFileSync(file + ".tmp", JSON.stringify(row, null, 2));
    renameSync(file + ".tmp", file);
    rows.push(row);
    console.log(
      row.accepted ? "PASS" : "FAIL",
      row.tests,
      row.seconds.toFixed(1) + "s",
      row.usage.credits.toFixed(3) + " est. credits",
    );
  }
  publish(dest, rows, cli);
  console.log(read(join(dest, "report.md")));
  console.log("Report:", dest);
  if (process.platform === "darwin")
    execFileSync("open", ["-R", join(dest, "twitter.png")]);
}
run();
