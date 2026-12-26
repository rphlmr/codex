import { mkdirSync, realpathSync, mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { Architecture } from "../../src/engine/config/contract.ts";
import type { ProjectOptions } from "../../src/engine/project/contract.ts";
import { inspectProject } from "../../src/engine/inspect.public.ts";

/** Exercise native presets independently of the options selected in the starter. */
export const codingPreset = {
  rules: { noLintDisable: true, kebabCase: true, maxParameters: 2 },
} satisfies Architecture;

/** Each caller owns an isolated project and disposes it when the test ends. */
export function makeProject(files: Record<string, string>) {
  const temp = mkdtempDisposableSync(join(tmpdir(), "feature-graph-"));
  const root = realpathSync(temp.path);

  function write(file: string, text: string) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }

  try {
    for (const [file, text] of Object.entries(files)) {
      write(file, text);
    }
  } catch (cause) {
    temp.remove();
    throw cause;
  }

  function scan(options: ProjectOptions & { readonly root?: never } = {}) {
    return inspectProject({ ...options, root });
  }

  return { root, scan, write, [Symbol.dispose]: () => temp.remove() };
}

/** Two named workspaces with a root export and a subpath pattern. */
export function makeWorkspace() {
  return {
    "package.json": JSON.stringify({ workspaces: ["apps/*", "packages/*"] }),
    "packages/labels/package.json": JSON.stringify({
      name: "@studio/labels",
      type: "module",
      exports: { ".": "./src/labels/api.ts", "./details/*": "./src/labels/*.ts" },
    }),
    "packages/labels/src/labels/api.ts": "export const title = 'blue';",
    "packages/labels/src/labels/keys.ts": "export const key = 123;",
    "packages/labels/src/labels/local.ts": "export const local = 1;",
    "apps/editor/package.json": JSON.stringify({ name: "editor", type: "module" }),
    "apps/editor/src/font/use.ts": 'import "@studio/labels";',
  };
}
