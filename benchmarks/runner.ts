import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { root, plan, read, execute } from "./pilot.ts";
import { collect, type Result } from "./collect.ts";
import { report } from "./report.ts";

if (process.argv[2] !== "--run") {
  console.table(
    plan.map(({ task, round, model, effort }) => ({
      task,
      round,
      model,
      effort,
    })),
  );
  console.log("Preview only. npm run pilot starts 12 billable attempts.");
} else {
  if (!existsSync(join(root, "node_modules/typescript/bin/tsc")))
    throw Error("Run npm ci in benchmarks first");
  const version = execFileSync("codex", ["--version"], {
    encoding: "utf8",
  }).trim();
  const dest = join(
    root,
    "results",
    new Date().toISOString().replaceAll(":", "-"),
  );
  mkdirSync(dest, { recursive: true });
  writeFileSync(
    join(dest, "environment.json"),
    JSON.stringify({
      version,
      node: process.version,
      platform: process.platform,
    }),
  );
  console.log(version, dest);
  const rows: Result[] = [];
  for (const [index, run] of plan.entries()) {
    const dir = join(dest, String(index + 1).padStart(2, "0"));
    console.log(index + 1, run.task, run.model, run.effort);
    execute(run, dir);
    const row = collect(
      dir,
      run,
      JSON.parse(read(join(dir, "run.json"))).seconds,
    );
    rows.push(row);
    writeFileSync(join(dir, "result.json"), JSON.stringify(row, null, 2));
    report(dest, rows);
    console.log(
      row.accepted ? "PASS" : "FAIL",
      row.seconds.toFixed(2) + "s",
      row.usage?.credits.toFixed(4) + " credits",
    );
  }
  console.log("Review blind.html before opening report.html in " + dest);
}
