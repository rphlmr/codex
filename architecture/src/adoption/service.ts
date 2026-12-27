import type { execFileSync } from "node:child_process";
import type * as fs from "node:fs";
import { join } from "node:path";

import type { Baseline } from "./contract.ts";
import { formatBaseline, parseBaseline } from "./compare.public.ts";

/** The same project-relative name is used locally and in the protected Git revision. */
export const baselineFile = "architecture.baseline.json";

interface Storage {
  readonly files: Pick<
    typeof fs,
    | "lstatSync"
    | "readFileSync"
    | "writeFileSync"
    | "mkdtempDisposableSync"
    | "renameSync"
    | "linkSync"
  >;
  readonly execute: typeof execFileSync;
  readonly environment: NodeJS.ProcessEnv;
  readonly root: string;
  readonly signal?: AbortSignal;
}

/** Keep Git optional. Only an explicit protected comparison reads a commit. */
export function createBaselineService({ files, execute, environment, root, signal }: Storage) {
  const path = join(root, baselineFile);

  function readLocal() {
    signal?.throwIfAborted();
    const file = files.lstatSync(path, { throwIfNoEntry: false });

    if (!file) {
      throw new Error(
        `Missing ${baselineFile}. Restore it or review the project with --discover before --baseline init.`,
      );
    }

    if (!file.isFile()) {
      throw new Error(`Expected a regular file at ${path}.`);
    }

    return files.readFileSync(path, "utf8");
  }

  function readBase(commit: string) {
    signal?.throwIfAborted();

    if (!/^(?:[\da-f]{40}|[\da-f]{64})$/.test(commit)) {
      throw new Error("Pass the full protected commit SHA to --base.");
    }

    const env = Object.fromEntries(
      Object.entries(environment).filter(([key]) => !key.startsWith("GIT_")),
    );
    let text: string;

    try {
      text = execute("git", ["cat-file", "blob", `${commit}^{commit}:./${baselineFile}`], {
        cwd: root,
        encoding: "utf8",
        env: { ...env, GIT_NO_REPLACE_OBJECTS: "1" },
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 64 * 1024 * 1024,
      });
    } catch (cause) {
      throw new Error(
        `Cannot read ${baselineFile} at ${commit}. Fetch the protected commit and check its baseline.`,
        { cause },
      );
    }

    return parseBaseline(text);
  }

  function save(baseline: Baseline, previous: string | null) {
    signal?.throwIfAborted();
    const text = formatBaseline(baseline);
    using directory = files.mkdtempDisposableSync(join(root, ".architecture-"));
    const next = join(directory.path, baselineFile);
    files.writeFileSync(next, text, { flag: "wx", flush: true });
    signal?.throwIfAborted();

    if (previous === null) {
      // Publishing the completed file with a hard link also rejects dangling symlinks.
      try {
        files.linkSync(next, path);
      } catch (cause) {
        throw new Error(
          `Cannot create ${path}. Initialization needs a writable directory and no existing baseline.`,
          { cause },
        );
      }

      return;
    }

    if (readLocal() !== previous) {
      throw new Error(`${path} changed during the scan. Review the changes and retry.`);
    }

    files.renameSync(next, path);
  }

  return { readBase, readLocal, save };
}
