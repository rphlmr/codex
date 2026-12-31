import assert from "node:assert/strict";
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";

import { compareBaseline, formatBaseline, parseBaseline } from "../adoption/compare.public.ts";
import { defineProject } from "../definitions/project.public.ts";
import { createFixture } from "../definitions/testing.public.ts";

await it("should detect a new dependency even when the number of violations stays the same", () => {
  const project = defineProject({});
  const shared = {
    "src/catalog/query.ts": "export const total = 1;",
    "src/catalog/write.ts": "export const save = 2;",
  };
  using original = createFixture({
    files: { ...shared, "src/cart/item.ts": 'import "../catalog/query.js";' },
  });
  using edited = createFixture({
    files: { ...shared, "src/cart/item.ts": 'import "../catalog/write.js";' },
  });

  const previous = project.discover({ root: original.root });
  const reviewed = formatBaseline(previous.baseline);
  const current = project.discover({ root: edited.root });
  const result = compareBaseline({ current, baseline: parseBaseline(reviewed) });

  assert.equal(current.report.issues.length, previous.report.issues.length);
  assert.equal(result.status, "regression");
  assert.equal(result.added[0]?.entry.target, "src/catalog/write.ts");
  assert.equal(result.retired[0]?.target, "src/catalog/query.ts");
});

await it("keeps a reviewed workspace import without making any new import public", () => {
  const project = defineProject({});
  const file = "apps/shop/src/item.ts";
  const name = "@studio/labels";
  const main = "./index.ts";
  const entry = 'import "@studio/labels";';

  function scan(manifest: { main: string; exports?: string }, source: string) {
    using app = createFixture({
      files: {
        "package.json": JSON.stringify({ workspaces: ["apps/*", "packages/*"] }),
        "apps/shop/package.json": JSON.stringify({ name: "shop", type: "module" }),
        [file]: source,
        "packages/labels/package.json": JSON.stringify({ name, ...manifest }),
        "packages/labels/index.ts": "export const title = 'blue';",
        "packages/labels/local.ts": "export const key = 1;",
      },
    });
    // Reproduce the workspace link created by the application's dependency install.
    mkdirSync(join(app.root, "node_modules/@studio"), { recursive: true });
    symlinkSync(
      join(app.root, "packages/labels"),
      join(app.root, "node_modules", name),
      "junction",
    );
    return project.discover({ root: app.root });
  }

  const { baseline } = scan({ main }, entry);
  const known = {
    file,
    code: "package_boundary",
    target: "packages/labels/index.ts",
    dependency: { specifier: name, phase: "runtime" },
  };
  assert.deepEqual(baseline.entries, [known]);
  const duplicate = scan({ main }, [entry, entry].join("\n"));
  const diff = compareBaseline({ current: duplicate, baseline });
  assert.equal(diff.status, "regression");
  assert.equal(diff.known, 1);
  assert.deepEqual(
    diff.added.map((addition) => addition.entry),
    [known],
  );

  // Only a separate, reviewed change to the package API makes the root public.
  const published = { main, exports: main };
  const root = scan(published, entry);
  assert.equal(compareBaseline({ current: root, baseline }).status, "stale");
  assert.equal(root.report.dependencies[0]?.resolution, "package_export");
  assert.deepEqual(root.baseline.entries, []);

  const deep = scan(published, 'import "@studio/labels/local.ts";');
  assert.deepEqual(deep.baseline.entries, [
    {
      file,
      code: "package_boundary",
      dependency: { specifier: "@studio/labels/local.ts", phase: "runtime" },
    },
  ]);
});
