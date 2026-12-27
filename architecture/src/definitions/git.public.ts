import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { z } from "zod";

import { parseDefinition } from "../engine/config/validation.public.ts";
import { isSource } from "../engine/ownership/contract.ts";
import { ProjectPathSchema, implementationFiles } from "./contract.ts";

const InventorySchema = z.strictObject({
  root: z.string().min(1),
  signal: z.instanceof(AbortSignal).exactOptional(),
  exclude: z.array(ProjectPathSchema).readonly().exactOptional(),
});

/** Supply tracked and new sources to the same project reader used by filesystem discovery. */
export function listGitFiles(input: z.input<typeof InventorySchema>) {
  const { root, exclude = [], signal } = parseDefinition(InventorySchema, input);
  signal?.throwIfAborted();

  // Git hooks may inherit a different index or worktree.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  const entries = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    {
      cwd: root,
      encoding: "utf8",
      env,
      maxBuffer: 8 * 1_024 * 1_024,
    },
  );

  // Match filesystem discovery. An external --root can have a different tool at the same relative path.
  const checker = relative(realpathSync(root), realpathSync(resolve(import.meta.dirname, "..")));
  const excluded = [...exclude];
  if (checker && !isAbsolute(checker) && checker !== ".." && !checker.startsWith(`..${sep}`)) {
    excluded.push(checker.split(sep).join("/"));
  }

  return entries
    .split("\0")
    .filter(
      (file) =>
        isSource(file) &&
        !excluded.some((dir) => file.startsWith(`${dir}/`)) &&
        existsSync(join(root, file)),
    );
}

/** Lower-level inventory helper for callers that inspect Git outside a project scan. */
export function gitSources(input: z.input<typeof InventorySchema>) {
  const files = listGitFiles(input);
  return { files, implementations: implementationFiles(files) };
}
