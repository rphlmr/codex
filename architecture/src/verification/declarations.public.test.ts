import assert from "node:assert/strict";
import { readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { createFixture } from "../definitions/testing.public.ts";
import { inspectDeclarations } from "./declarations.public.ts";

const vendor = {
  "node_modules/canvas-kit/package.json": JSON.stringify({
    name: "canvas-kit",
    types: "index.d.ts",
  }),
  "node_modules/canvas-kit/index.d.ts":
    "export class Brush { stop(): void } export function create(): Brush;",
};
const entries = { under: "src", marker: "paint.public.ts" };
const entry = "src/editor/paint.public.ts";
const view = "src/editor/view.ts";
const machine = "src/editor/brush.ts";
const alias = {
  ...vendor,
  [entry]: 'import type { View } from "./view.js"; export type PublicView = View;',
  [view]: 'import type { make } from "./brush.js"; export type View = ReturnType<typeof make>;',
};

await describe("portable TypeScript declarations", async () => {
  await it("finds a dependency inferred through a private declaration and a public alias without touching the checkout", () => {
    using app = createFixture({
      files: {
        ...alias,
        [machine]: 'import {create} from "canvas-kit"; export function make() { return create(); }',
      },
    });
    const options = { root: app.root, entries };
    const before = readdirSync(app.root, { recursive: true });
    assert.deepEqual(inspectDeclarations(options), [
      { entry, route: [entry, view, machine], specifier: "canvas-kit" },
    ]);
    assert.deepEqual(inspectDeclarations({ ...options, allowPackages: ["canvas-kit"] }), []);
    assert.deepEqual(readdirSync(app.root, { recursive: true }), before);
  });

  await it("ignores a private implementation dependency that disappeared from the public declarations", () => {
    using app = createFixture({
      files: {
        ...alias,
        [machine]:
          'import {create} from "canvas-kit"; export function make(): {stop(): void} { return create(); }',
      },
    });
    assert.deepEqual(inspectDeclarations({ root: app.root, entries: [entry] }), []);
  });

  await it("walks cyclic declarations once per entry and respects package boundaries", () => {
    const other = "src/other/paint.public.ts";
    const shared = "src/editor/shared.ts";
    using app = createFixture({
      files: {
        ...vendor,
        "node_modules/canvas-kit/sub.d.ts": "export type Name = string;",
        [entry]: 'export type { A } from "./shared.js";',
        [other]: 'export type { A } from "../editor/shared.js";',
        [shared]:
          'import type { B } from "./detail.js"; export type A = {next?: B, name: import("canvas-kit/sub").Name};',
        "src/editor/detail.ts":
          'import type { A } from "./shared.js"; export type B = {previous?: A};',
      },
    });
    const options = { root: app.root, entries };
    assert.deepEqual(inspectDeclarations({ ...options, allowPackages: ["canvas-kit"] }), []);
    assert.deepEqual(
      inspectDeclarations({ ...options, allowPackages: ["canvas"] }),
      [entry, other].map((file) => ({
        entry: file,
        route: [file, shared],
        specifier: "canvas-kit/sub",
      })),
    );
  });

  await it("keeps declaration mode and import-equals references in typed CommonJS modules", () => {
    using app = createFixture({
      files: {
        ...vendor,
        "src/index.cts": 'import Lib = require("canvas-kit"); export type Brush = Lib.Brush;',
      },
    });
    assert.deepEqual(inspectDeclarations({ root: app.root, entries: ["src/index.cts"] }), [
      { entry: "src/index.cts", route: ["src/index.cts"], specifier: "canvas-kit" },
    ]);
  });

  await it("does not resolve a public type from a declaration which was never emitted", () => {
    using app = createFixture({
      files: {
        [entry]: 'export type { Ink } from "./ink.js";',
        "src/editor/ink.d.ts": "export type Ink = string;",
      },
    });
    assert.deepEqual(inspectDeclarations({ root: app.root, entries }), [
      { entry, route: [entry], specifier: "./ink.js" },
    ]);
  });

  await it("reports invalid source and failed inference instead of silently publishing any", () => {
    for (const [source, reason] of [
      ["const =", /paint\.public\.ts/],
      ['import {create} from "./absent.js"; export const make = () => create();', /absent\.js/],
      ["export const name: string = 42;", /TS2322/],
    ] as const) {
      using app = createFixture({ files: { [entry]: source } });
      assert.throws(() => inspectDeclarations({ root: app.root, entries }), reason);
    }
  });

  await it("requires a real entry and rejects broad exceptions and escaping paths", () => {
    using fixture = createFixture({ files: { "src/start.ts": "export const a = 1;" } });
    const root = fixture.root;
    assert.throws(() => inspectDeclarations({ root, entries }), /No declaration entries/);
    assert.throws(() => inspectDeclarations({ root, entries: [] }));
    assert.throws(() => inspectDeclarations({ root, entries: ["../outside.ts"] }));
    assert.throws(() =>
      inspectDeclarations({ root, entries: ["src/start.ts"], allowPackages: ["../bad"] }),
    );
    assert.throws(() =>
      inspectDeclarations({ root, entries: ["src/start.ts"], allowPackages: ["@scope"] }),
    );
  });

  await it("supports checked JavaScript and TSX entry modules", () => {
    using fixture = createFixture({
      files: {
        "src/index.js": "export const point = {x: 1};",
        "src/panel.tsx": "export type Panel = {color: string};",
      },
    });
    assert.deepEqual(
      inspectDeclarations({ root: fixture.root, entries: ["src/index.js", "src/panel.tsx"] }),
      [],
    );
  });

  await it("rejects links to a source outside the project through an otherwise local dependency", () => {
    using other = createFixture({ files: { "outside.ts": "export type Paint = string;" } });
    using app = createFixture({ files: { "start.ts": 'export type {Paint} from "./hidden.js";' } });
    symlinkSync(join(other.root, "outside.ts"), join(app.root, "hidden.ts"));
    assert.throws(
      () => inspectDeclarations({ root: app.root, entries: ["start.ts"] }),
      /inside the project/,
    );
  });
});
