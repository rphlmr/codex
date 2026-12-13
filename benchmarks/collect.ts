import { join } from "node:path";
import { read, type Run } from "./pilot.ts";
import { grade, measure, checkProfile } from "./grade.ts";
import { randomBytes } from "node:crypto";
export function collect(dir: string, run: Run, seconds: number, cli = true) {
  const usage = cli ? measure(read(join(dir, "events.jsonl")), run) : null;
  if (usage && !checkProfile(usage.id, run))
    throw Error(
      "Cannot verify requested model/effort in session trace: " + dir,
    );
  const changes = read(join(dir, "changes.txt"))
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t"));
  const scope = changes.every(
    ([a, b, path]) =>
      ["index.ts", "index.test.mjs"].includes(path) && a !== "-" && b !== "-",
  );
  const lines = changes.reduce((sum, [a, b]) => sum + Number(a) + Number(b), 0);
  const checks = grade(dir, run.task);
  return {
    blind: randomBytes(5).toString("hex"),
    ...run,
    seconds,
    usage,
    scope,
    lines,
    ...checks,
    accepted: scope && checks.accepted,
    diff: read(join(dir, "diff.patch")),
  };
}
export type Result = ReturnType<typeof collect>;
