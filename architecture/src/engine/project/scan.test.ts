import assert from "node:assert/strict";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { makeProject, makeWorkspace } from "../../../test/project/fixture.ts";

const peerConfig = (file: string) =>
  JSON.stringify({ compilerOptions: { paths: { peer: [file] } } });

await describe("TypeScript project adapter", async () => {
  await it("should resolve inherited path aliases for every static form including require and dynamic import", () => {
    using project = makeProject({
      "config/shared.json": JSON.stringify({
        compilerOptions: {
          module: "ESNext",
          moduleResolution: "bundler",
          paths: { "paint/*": ["../absent/*", "../src/palette/*"] },
        },
      }),
      "tsconfig.json": '{"extends":"./config/shared.json","include":["other"]}',
      "src/palette/shade.ts": "export interface Tone {}",
      "src/palette/contract.ts": "export interface View {}",
      "src/studio/create.ts": [
        'import "paint/contract";',
        'import type { Tone } from "paint/shade";',
        'export { Tone } from "paint/shade";',
        'type Blue = import("paint/shade").Tone;',
        'const read = () => import("paint/shade");',
        'const color = require("paint/shade");',
        'import "paint/typo";',
      ].join("\n"),
    });

    const { issues } = project.scan();

    assert.deepEqual(
      issues.filter((issue) => issue.code === "private_import").map((issue) => issue.line),
      [2, 3, 4, 5, 6],
    );
    assert.equal(issues[0]?.target, "src/palette/shade.ts");
    assert.equal(issues.at(-1)?.code, "unresolved_import");
  });

  await it("should distinguish ESM and CommonJS conditions within the same source", () => {
    using project = makeProject({
      "package.json": JSON.stringify({
        type: "module",
        imports: {
          "#settings": { import: "./src/prefs/contract.js", require: "./src/prefs/store.js" },
        },
      }),
      "src/prefs/contract.ts": "",
      "src/prefs/store.ts": "",
      "src/account/read.ts": 'import "#settings";\nconst snapshot = require("#settings");',
    });

    const { issues } = project.scan();

    assert.equal(issues.length, 1);
    assert.equal(issues[0]?.line, 2);
    assert.equal(issues[0]?.target, "src/prefs/store.ts");
  });

  await it("should inspect JavaScript, TSX, module-specific extensions and literal template strings", () => {
    using project = makeProject({
      "src/ui/widget.jsx": 'import "../feed/detail.js"; export const Card = () => <div/>;',
      "src/feed/detail.tsx": "export const Item = () => <span/>;",
      "src/ui/legacy.cts": 'import type ctx = require("../feed/flags.cjs");',
      "src/feed/flags.cts": "export type Flag = number;",
      "src/ui/load.mjs": "import(`../feed/flags.cjs`);",
      "src/ui/client.js": "const load = name => import(name);",
    });

    const { issues } = project.scan();

    assert.deepEqual(
      issues.map((issue) => issue.code),
      ["dynamic_import", "private_import", "private_import", "private_import"],
    );
  });

  await it("should detect cross-package deep imports, hidden exports and self-imports even without node_modules links", () => {
    using project = makeProject({
      ...makeWorkspace(),
      "apps/editor/src/font/use.ts": [
        'import "@studio/labels";',
        'import "@studio/labels/details/keys";',
        'import "@studio/labels/local";',
        'import "../../../../packages/labels/src/labels/api.js";',
      ].join("\n"),
      "packages/labels/src/release/notes.ts": 'import "@studio/labels";',
    });

    const { issues, dependencies } = project.scan();

    assert.deepEqual(
      issues.map(({ code, line }) => [code, line]),
      [
        ["package_boundary", 3],
        ["package_boundary", 4],
        ["private_import", 1],
      ],
    );
    assert.equal(dependencies[1]?.target, "packages/labels/src/labels/keys.ts");
  });

  await it("should reject a workspace paths alias that silently replaces an exported module", () => {
    using project = makeProject({
      ...makeWorkspace(),
      "apps/editor/tsconfig.json": JSON.stringify({
        compilerOptions: {
          paths: { "@studio/labels": ["../../packages/labels/src/labels/local.ts"] },
        },
      }),
    });

    const { issues } = project.scan();

    assert.equal(issues[0]?.code, "package_boundary");
    assert.equal(issues[0]?.target, "packages/labels/src/labels/local.ts");
  });

  await it("should use the nearest config per file and report cycles across config boundaries", () => {
    using project = makeProject({
      "src/letters/tsconfig.json":
        '{"compilerOptions":{"paths":{"peer":["../numbers/contract.ts"]}}}',
      "src/numbers/tsconfig.json":
        '{"compilerOptions":{"paths":{"peer":["../letters/contract.ts"]}}}',
      "src/letters/contract.ts": 'import "peer";',
      "src/numbers/contract.ts": 'import "peer";',
    });

    const { issues } = project.scan();

    assert.equal(issues[0]?.code, "file_cycle");
  });

  await it("resolves a transitive file in its own config in either traversal order", () => {
    for (const [from, to] of [
      ["a", "b"],
      ["b", "a"],
    ] as const) {
      const caller = `src/${from}`;
      const library = `src/${to}`;
      const config = `${library}/tsconfig.json`;
      using project = makeProject({
        [`${caller}/tsconfig.json`]: peerConfig("./ok.ts"),
        [`${caller}/use.ts`]: `import "../${to}/contract.js";`,
        [`${caller}/ok.ts`]: "",
        [config]: peerConfig("./bad.test.ts"),
        [`${library}/contract.ts`]: 'import "peer";',
        [`${library}/bad.test.ts`]: "",
        [`${library}/ok.ts`]: "",
      });

      for (const scope of [[], [library]]) {
        const { issues } = project.scan({ scope });
        assert.deepEqual(
          issues.map(({ file, target, code }) => [file, target, code]),
          [[`${library}/contract.ts`, `${library}/bad.test.ts`, "test_import"]],
        );
      }
      project.write(config, peerConfig("./ok.ts"));
      assert.deepEqual(project.scan().issues, []);
    }
  });

  await it("should fail visibly for broken configurations, empty scopes, parse errors and cancellation", () => {
    using project = makeProject({});
    assert.throws(() => project.scan(), /No implementation files/);
    project.write("src/edit.ts", "const = ");
    assert.throws(() => project.scan(), /edit.ts:1 TS/);
    project.write("src/edit.ts", "export {};");
    assert.throws(() => project.scan({ scope: ["absent"] }), /absent/);
    assert.throws(() => project.scan({ signal: AbortSignal.abort() }), { name: "AbortError" });
    project.write("tsconfig.json", '{"extends":"./absent.json"}');
    assert.throws(() => project.scan(), /TS5083.*absent/);
  });

  await it("should canonicalize a link to a private file and reject targets outside a supplied inventory", () => {
    using project = makeProject({
      "src/albums/play.ts": 'import "./shortcut.js";',
      "src/media/store.ts": "export const source = 1;",
    });

    symlinkSync(
      join(project.root, "src/media/store.ts"),
      join(project.root, "src/albums/shortcut.ts"),
    );

    assert.equal(project.scan().issues[0]?.code, "private_import");
    assert.equal(
      project.scan({ files: ["src/albums/play.ts"] }).issues[0]?.code,
      "outside_project",
    );
  });
});

await describe("source identity", async () => {
  await it("should not let an adjacent declaration hide an imported JavaScript implementation", () => {
    using project = makeProject({
      "src/order/use.ts": 'import "../pricing/adjust.js";',
      "src/pricing/adjust.js": "export const fee = 2;",
      "src/pricing/adjust.d.ts": "export declare const fee: number;",
    });

    const { issues } = project.scan();

    assert.equal(issues[0]?.code, "private_import");
    assert.equal(issues[0]?.target, "src/pricing/adjust.js");
  });

  await it("should distinguish a declared workspace runtime target from its type declaration", () => {
    using project = makeProject({
      ...makeWorkspace(),
      "packages/labels/package.json": JSON.stringify({
        name: "@studio/labels",
        exports: { ".": { types: "./dist/index.d.ts", import: "./src/labels/api.ts" } },
      }),
      "packages/labels/dist/index.d.ts": "export declare const title: string;",
    });

    const { issues, dependencies } = project.scan();

    assert.deepEqual(issues, []);
    assert.equal(dependencies[0]?.target, "packages/labels/src/labels/api.ts");
  });

  await it("should normalize roots and protect a feature whose name resembles an output directory", () => {
    using project = makeProject({
      "src/build/plan.ts": "export function plan() {}",
      "src/page/show.ts": 'import "../build/plan.js";',
    });

    const { issues } = project.scan({ featuresIn: ["./src/"] });

    assert.equal(issues[0]?.code, "private_import");
  });

  await it("should accept existing non-code assets and report missing files", () => {
    using project = makeProject({
      "src/web/load.ts": 'import "./theme.css";\nimport "./absent.svg";',
      "src/web/theme.css": "body {}",
    });

    const { issues } = project.scan();

    assert.deepEqual(
      issues.map((item) => item.line),
      [2],
    );
  });
});
