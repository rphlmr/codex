import { execFileSync } from "node:child_process";

import { makeChecker } from "../consumer/fixture.ts";

export const file = "architecture.baseline.json";
export const appFile = "src/cart/item.ts";
export const privateImport = 'import "../catalog/query.js";';

export function makeCart() {
  const app = makeChecker();
  app.write(appFile, privateImport);
  app.write("src/catalog/contract.ts", "export const total = 1;");
  app.write("src/catalog/query.ts", "export const query = 2;");

  return app;
}

// Use unreachable Git objects in the disposable fixture. Never change a branch, index or user checkout.
export function protectedCommit(root: string, input: string | { directory: string; text: string }) {
  const inherit = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  const env = {
    ...inherit,
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  const git = (args: string[], stdin = "") =>
    execFileSync("git", args, { cwd: root, env, input: stdin, encoding: "utf8" }).trimEnd();

  git(["init", "--quiet"]);
  const blob = git(
    ["hash-object", "-w", "--stdin"],
    typeof input === "string" ? input : input.text,
  );
  const local = git(["mktree"], `100644 blob ${blob}\t${file}\n`);
  const tree =
    typeof input === "string"
      ? local
      : git(["mktree"], `040000 tree ${local}\t${input.directory}\n`);

  return git(["commit-tree", tree], "Fixture\n");
}
