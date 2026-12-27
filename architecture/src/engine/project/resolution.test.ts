import assert from "node:assert/strict";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { makeProject, makeWorkspace } from "../../../test/project/fixture.ts";

await describe("workspace conditions", async () => {
  await it("should preserve the importer's Bundler conditions with and without a workspace link", () => {
    using project = makeProject({
      ...makeWorkspace(),
      "apps/editor/tsconfig.json": JSON.stringify({
        compilerOptions: { module: "ESNext", moduleResolution: "bundler" },
      }),
      "packages/labels/package.json": JSON.stringify({
        name: "@studio/labels",
        exports: { ".": { node: "./src/labels/keys.ts", import: "./src/labels/api.ts" } },
      }),
      "node_modules/@studio/.keep": "",
    });

    const unlinked = project.scan();
    symlinkSync(
      join(project.root, "packages/labels"),
      join(project.root, "node_modules/@studio/labels"),
      "junction",
    );
    const linked = project.scan();

    for (const result of [unlinked, linked]) {
      assert.deepEqual(result.issues, []);
      assert.equal(result.dependencies[0]?.target, "packages/labels/src/labels/api.ts");
    }
  });

  await it("should resolve declarations and executed code independently across workspace links", () => {
    using project = makeProject({
      ...makeWorkspace(),
      "apps/editor/src/font/use.ts": [
        'import type { Title } from "@studio/labels";',
        'import { title } from "@studio/labels";',
        'const { key } = require("@studio/labels");',
      ].join("\n"),
      "packages/labels/package.json": JSON.stringify({
        name: "@studio/labels",
        exports: {
          ".": {
            types: "./src/labels/contract.ts",
            import: "./src/labels/fake.test.ts",
            require: "./src/labels/keys.ts",
          },
        },
      }),
      "packages/labels/src/labels/contract.ts": "export type Title = string;",
      "packages/labels/src/labels/fake.test.ts": "export const title = 'test';",
      "node_modules/@studio/.keep": "",
    });

    const unlinked = project.scan();
    symlinkSync(
      join(project.root, "packages/labels"),
      join(project.root, "node_modules/@studio/labels"),
      "junction",
    );
    const linked = project.scan();

    for (const result of [unlinked, linked]) {
      assert.deepEqual(
        result.issues.map(({ line, code }) => [line, code]),
        [[2, "test_import"]],
      );
      assert.deepEqual(
        result.dependencies.map(({ target }) => target),
        [
          "packages/labels/src/labels/contract.ts",
          "packages/labels/src/labels/fake.test.ts",
          "packages/labels/src/labels/keys.ts",
        ],
      );
    }
  });

  for (const moduleResolution of ["NodeNext", "Bundler"]) {
    await it(`does not load a types-only export through a workspace link under ${moduleResolution}`, () => {
      const module = moduleResolution === "Bundler" ? "ESNext" : "NodeNext";
      const types = "./src/labels/api.ts";
      const runtime = "./src/labels/keys.ts";
      using project = makeProject({
        ...makeWorkspace(),
        "apps/editor/tsconfig.json": JSON.stringify({
          compilerOptions: { module, moduleResolution },
        }),
        "packages/labels/src/labels/api.ts": "export type Title = string;",
        "packages/labels/package.json": JSON.stringify({
          name: "@studio/labels",
          exports: {
            ".": { types },
            "./import": { types, import: runtime },
            "./require": { types, require: runtime },
          },
        }),
        "apps/editor/src/font/use.ts": [
          'import type { Title } from "@studio/labels";',
          'import "@studio/labels";',
          'require("@studio/labels");',
          'import "@studio/labels/import";',
          'require("@studio/labels/import");',
          'import "@studio/labels/require";',
          'require("@studio/labels/require");',
        ].join("\n"),
        "node_modules/@studio/.keep": "",
      });

      const unlinked = project.scan();
      symlinkSync(
        join(project.root, "packages/labels"),
        join(project.root, "node_modules/@studio/labels"),
        "junction",
      );
      const linked = project.scan();

      for (const result of [unlinked, linked]) {
        assert.deepEqual(
          result.issues.map(({ line, code }) => [line, code]),
          [2, 3, 5, 6].map((line) => [line, "package_boundary"]),
        );
        assert.deepEqual(
          result.dependencies.map(({ phase, resolution }) => [phase, resolution]),
          [
            ["type", "package_export"],
            ["runtime", "undeclared"],
            ["runtime", "undeclared"],
            ["runtime", "package_export"],
            ["runtime", "undeclared"],
            ["runtime", "undeclared"],
            ["runtime", "package_export"],
          ],
        );
        assert.equal(result.dependencies[0]?.target, "packages/labels/src/labels/api.ts");
        assert.equal(result.dependencies[3]?.target, "packages/labels/src/labels/keys.ts");
        assert.equal(result.dependencies[6]?.target, "packages/labels/src/labels/keys.ts");
      }
      assert.equal(unlinked.dependencies[1]?.target, null);
      assert.equal(linked.dependencies[1]?.target, "packages/labels/src/labels/api.ts");
    });
  }

  await it("should retain explicit type-only package imports and fail on hidden runtime paths", () => {
    using project = makeProject({
      "package.json": JSON.stringify({
        type: "module",
        imports: {
          "#keys": {
            import: { "types@>=5.0": "./src/vault/contract.ts", default: "./src/vault/key.ts" },
          },
          "#types": { types: "./src/vault/contract.ts" },
        },
      }),
      "src/vault/contract.ts": "export interface Key {}",
      "src/vault/key.ts": "export const secret = 'fixture';",
      "src/box/open.ts": 'import type { Key } from "#keys";\nimport "#keys";\nimport "#types";',
    });

    const { dependencies, issues } = project.scan();

    assert.equal(dependencies[0]?.target, "src/vault/contract.ts");
    assert.deepEqual(
      issues.map(({ line, code }) => [line, code]),
      [
        [2, "private_import"],
        [3, "unresolved_import"],
      ],
    );
  });

  await it("should require an export when importing across the root package boundary", () => {
    using project = makeProject({
      ...makeWorkspace(),
      "packages/labels/src/labels/title.public.ts": "export const title = 'test';",
      "src/title.public.ts": "export const fallback = '';",
      "src/home/load.ts": 'import "../../packages/labels/src/labels/title.public.js";',
      "apps/editor/src/font/other.ts": 'import "../../../../src/title.public.js";',
    });

    const { issues } = project.scan();

    assert.deepEqual(
      issues.map(({ code }) => code),
      ["package_boundary", "package_boundary"],
    );
    assert.deepEqual(project.scan({ rootWorkspace: "container" }).issues, []);
  });
});

await describe("mixed imports", async () => {
  await it("should check both destinations when inline type members and values resolve to different files", () => {
    using project = makeProject({
      "package.json": JSON.stringify({
        type: "module",
        imports: { "#fees": { types: "./src/fees/row.ts", import: "./src/fees/contract.ts" } },
      }),
      "src/fees/row.ts": "export interface Fee {}",
      "src/fees/contract.ts": "export const rate = 1;",
      "src/orders/use.ts": [
        'import { type Fee } from "#fees";',
        'import { type Fee as Item, rate } from "#fees";',
        'export { type Fee as Price, rate as defaultRate } from "#fees";',
        'import { rate as base } from "#fees";',
      ].join("\n"),
    });

    const { dependencies, issues } = project.scan();

    assert.deepEqual(
      issues.map(({ line, code }) => [line, code]),
      [
        [1, "private_import"],
        [2, "private_import"],
        [3, "private_import"],
      ],
    );
    assert.deepEqual(
      dependencies.filter((edge) => edge.phase === "runtime").map((edge) => edge.selections),
      [
        [],
        [{ phase: "runtime", name: "rate" }],
        [{ phase: "runtime", name: "rate" }],
        [{ phase: "runtime", name: "rate" }],
      ],
    );
    assert.equal(
      dependencies.filter((edge) => edge.phase === "type" && edge.target === "src/fees/row.ts")
        .length,
      3,
    );
  });

  await it("should keep test imports forbidden in both conditional targets of a workspace", () => {
    using project = makeProject({
      ...makeWorkspace(),
      "apps/editor/src/font/use.ts": 'import { type Title, title } from "@studio/labels";',
      "packages/labels/package.json": JSON.stringify({
        name: "@studio/labels",
        exports: { ".": { types: "./src/labels/fixture.test.ts", import: "./src/labels/api.ts" } },
      }),
      "packages/labels/src/labels/fixture.test.ts": "export type Title = string;",
    });

    const { issues } = project.scan();

    assert.deepEqual(
      issues.map(({ code, target }) => [code, target]),
      [["test_import", "packages/labels/src/labels/fixture.test.ts"]],
    );
  });
});

await describe("nested package scopes", async () => {
  await it("should respect each source file's nearest import map without creating undeclared workspaces", () => {
    const files = {
      "package.json": JSON.stringify({
        type: "module",
        imports: { "#rules": "./src/billing/contract.ts" },
      }),
      "src/package.json": JSON.stringify({
        type: "module",
        imports: { "#rules": { types: "./billing/contract.ts", import: "./billing/calculate.ts" } },
      }),
      "src/billing/contract.ts": "export interface Rate {}",
      "src/billing/calculate.ts": "export const rate = 1;",
      "src/cart/apply.ts": 'import type { Rate } from "#rules";\nimport "#rules";',
    };
    using project = makeProject(files);

    for (const result of [project.scan(), project.scan({ files: Object.keys(files) })]) {
      assert.deepEqual(
        result.issues.map(({ line, code }) => [line, code]),
        [[2, "private_import"]],
      );
      assert.equal(result.dependencies[1]?.target, "src/billing/calculate.ts");
      assert.ok(result.sources.every(({ workspace }) => workspace === ""));
    }
  });
});

await describe("workspace aliases", async () => {
  await it("should reject a local alias that substitutes the type entry for the runtime export", () => {
    using project = makeProject({
      ...makeWorkspace(),
      "apps/editor/tsconfig.json": JSON.stringify({
        compilerOptions: {
          module: "NodeNext",
          paths: { "@studio/labels": ["../../packages/labels/src/labels/local.ts"] },
        },
      }),
      "packages/labels/package.json": JSON.stringify({
        name: "@studio/labels",
        exports: { ".": { types: "./src/labels/local.ts", import: "./src/labels/api.ts" } },
      }),
      "apps/editor/src/font/use.ts":
        'import type { Title } from "@studio/labels";\nimport "@studio/labels";',
    });

    const { issues } = project.scan();

    assert.deepEqual(
      issues.map(({ line, code }) => [line, code]),
      [[2, "package_boundary"]],
    );
    assert.equal(issues[0]?.target, "packages/labels/src/labels/local.ts");
  });
});
