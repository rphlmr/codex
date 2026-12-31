import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeProject, makeWorkspace } from "../../../test/project/fixture.ts";

await describe("public entries", async () => {
  await it("should reject indirect public forwarding but permit functions that compose private values", () => {
    using project = makeProject({
      "src/travel/private.ts": "export const city = 'Paris';",
      "src/travel/lookup.public.ts": [
        'import * as db from "./private.js";',
        'import {city as place} from "./private.js";',
        'export {city} from "./private.js";',
        'export type * from "./private.js";',
        "export { place as here };",
        "const middle = (place as string)!; export const again = middle;",
        "const { city: alias } = db; export default alias;",
        'export const copy = db["city"];',
        "export function read() { return db.city; }",
        "export const getCity = () => place;",
      ].join("\n"),
    });

    const { issues } = project.scan();

    assert.deepEqual(
      issues.map((item) => item.line),
      [3, 4, 5, 6, 7, 8],
    );
    assert.ok(issues.every((item) => item.code === "public_forward"));
  });

  await it("should allow an entry and its service to share one type without changing ownership", () => {
    using project = makeProject({
      "src/cart/item.ts": "export interface Item { count: number }",
      "src/cart/service.ts":
        'import type { Item } from "./item.js"; export const size = (i: Item) => i.count;',
      "src/cart/read.public.ts": [
        'import type { Item } from "./item.js";',
        'import { size } from "./service.js";',
        "export type Product = Item;",
        "export function quantity(item: Product) { return size(item); }",
      ].join("\n"),
      "src/store/use.ts": 'import type { Product } from "../cart/read.public.js";',
    });

    const normal = project.scan();
    const strict = project.scan({ publicTypeAliases: "forbid" });

    assert.deepEqual(normal.issues, []);
    assert.deepEqual(strict.sources, normal.sources);
    assert.deepEqual(strict.dependencies, normal.dependencies);
    assert.deepEqual(
      strict.issues.map(({ code, file, line }) => [code, file, line]),
      [["public_type_alias", "src/cart/read.public.ts", 3]],
    );
    assert.deepEqual(
      project.scan({ scope: ["src/store"], publicTypeAliases: "forbid" }).issues,
      [],
    );
  });

  await it("should enforce private imports, workspace exports and direct re-exports in both modes", () => {
    using project = makeProject({
      ...makeWorkspace(),
      "apps/editor/src/layout/row.ts": "export interface Row {}",
      "apps/editor/src/font/contract.ts": [
        'import type { Row } from "../layout/row.js";',
        "export type FontRow = Row;",
        'export type Label = import("../../../../packages/labels/src/labels/keys.js").Label;',
        'export type { Row } from "../layout/row.js";',
      ].join("\n"),
      "packages/labels/src/labels/keys.ts": "export interface Label {}",
    });

    const normal = project.scan();
    const strict = project.scan({ publicTypeAliases: "forbid" });

    assert.deepEqual(
      normal.issues.map(({ line, code }) => [line, code]),
      [
        [1, "private_import"],
        [3, "package_boundary"],
        [4, "private_import"],
        [4, "public_forward"],
      ],
    );
    assert.deepEqual(
      strict.issues.filter(({ code }) => code !== "public_type_alias"),
      normal.issues,
    );
    assert.equal(strict.issues.length, normal.issues.length + 2);
  });

  await it("should make type aliases optional and always reject CommonJS forwarding", () => {
    using project = makeProject({
      "src/cart/item.ts": "export interface Record { count: number }",
      "src/cart/contract.ts": [
        'import type { Record as Row } from "./item.js";',
        "type Cached = Row;",
        "export type Product = Cached;",
        "export interface Quantity { amount: Row['count'] }",
        'export type Copy = import("./item.js").Record;',
      ].join("\n"),
      "src/offers/details.cjs": "exports.rate = 1;",
      "src/offers/contract.cjs": 'module.exports = require("./details.cjs");',
    });

    assert.deepEqual(
      project.scan().issues.map(({ code }) => code),
      ["public_forward"],
    );
    const { issues } = project.scan({ publicTypeAliases: "forbid" });

    assert.deepEqual(
      issues.map((issue) => [issue.code, issue.line]),
      [
        ["public_type_alias", 3],
        ["public_type_alias", 5],
        ["public_forward", 1],
      ],
    );
  });

  await it("should catch CommonJS object forwards without flagging locally implemented methods", () => {
    using project = makeProject({
      "src/catalog/private.cjs": "exports.search = (input) => input;",
      "src/catalog/contract.cjs": [
        'const { search } = require("./private.cjs");',
        "module.exports = { search };",
      ].join("\n"),
      "src/catalog/read.public.cjs": [
        'const api = require("./private.cjs");',
        'module["exports"] = { lookup: api.search, ["find"]: api.search };',
      ].join("\n"),
      "src/catalog/wrapped.public.cjs": [
        'const { search: read } = require("./private.cjs");',
        "module.exports = { lookup(input) { return read(input); }, find: (input) => read(input) };",
      ].join("\n"),
      "src/catalog/copy.public.cjs": 'module.exports = ({ ...require("./private.cjs") });',
      "src/catalog/find.public.cts": [
        'const { search: find } = require("./private.cjs");',
        "export = { find } as const;",
      ].join("\n"),
    });

    assert.deepEqual(
      project.scan().issues.map(({ file, line, code }) => [file, line, code]),
      [
        ["src/catalog/contract.cjs", 2, "public_forward"],
        ["src/catalog/copy.public.cjs", 1, "public_forward"],
        ["src/catalog/find.public.cts", 2, "public_forward"],
        ["src/catalog/read.public.cjs", 2, "public_forward"],
      ],
    );
  });

  await it("should separate type-only bindings from local runtime declarations of the same name", () => {
    using project = makeProject({
      "src/catalog/service.ts": "export type search = string; export const load = () => 1;",
      "src/catalog/contract.ts": [
        'import type { search } from "./service.ts";',
        "function search(input: search) { return input; }",
        "export default search;",
        "export type Query = search;",
      ].join("\n"),
      "src/catalog/read.public.ts": [
        'import { type search, load } from "./service.ts";',
        "function search(input: search) { return input; }",
        "export const read = search;",
        "export const fetch = load;",
      ].join("\n"),
    });

    const report = project.scan({ publicTypeAliases: "forbid" });

    assert.deepEqual(
      report.issues.map(({ file, line, code }) => [file, line, code]),
      [
        ["src/catalog/contract.ts", 4, "public_type_alias"],
        ["src/catalog/read.public.ts", 4, "public_forward"],
      ],
    );
  });

  await it("should distinguish unchanged generic aliases from derived types", () => {
    using project = makeProject({
      "src/feed/store.ts": "export interface Row<T> { readonly value: T } export const size = 1;",
      "src/feed/contract.ts": [
        'import type { Row } from "./store.js";',
        "export type Copy<Item> = Row<Item>;",
        "export type Cards = Row<string>;",
        'export type Other<Item> = import("./store.js").Row<Item>;',
        'export type Card = import("./store.js").Row<number>;',
        "type Local<T> = Row<T>;",
        "export type Entry<U> = Local<U>;",
        "export type Restricted<T extends string> = Row<T>;",
        'export type Preferred<T = string> = import("./store.js").Row<T>;',
        "export type ReadOnly<out T> = Row<T>;",
        'export type Size = typeof import("./store.js").size;',
        "type Narrow<T extends number> = Row<T>;",
        "export type NumberRow<T extends number> = Narrow<T>;",
        "type Text<T = string> = Row<T>;",
        "export type DefaultRow = Text;",
      ].join("\n"),
    });

    const { issues } = project.scan({ publicTypeAliases: "forbid" });

    assert.deepEqual(
      issues.map(({ code, line }) => [code, line]),
      [
        ["public_type_alias", 2],
        ["public_type_alias", 4],
        ["public_type_alias", 7],
      ],
    );
  });

  await it("should let a local type and value have distinct origins even with the same name", () => {
    using project = makeProject({
      "src/studio/colors.ts": "export const blue = 'blue'; export interface Color {}",
      "src/studio/contract.ts": [
        'import { blue, type Color } from "./colors.js";',
        "const Local = blue;",
        "type Local = number;",
        "export const copy = Local;",
        "export type Count = Local;",
        "const Other = 1;",
        "type Other = Color;",
        "export const count = Other;",
        "export type Clone = Other;",
        "export type Identity<Color> = Color;",
      ].join("\n"),
    });

    const { issues } = project.scan({ publicTypeAliases: "forbid" });

    assert.deepEqual(
      issues.map(({ code, line }) => [code, line]),
      [
        ["public_forward", 4],
        ["public_type_alias", 9],
      ],
    );
  });

  await it("should distinguish an export list of local declarations from a forwarded binding", () => {
    using project = makeProject({
      "src/filters/contract.ts": "const size = 1;\nexport { size };",
    });

    assert.equal(project.scan().issues[0]?.code, "public_list");
    project.write("src/filters/contract.ts", "export const size = 1;");
    assert.deepEqual(project.scan().issues, []);
  });
});

await describe("import boundaries", async () => {
  await it("should block production imports of test code without trying to compile the test bodies", () => {
    using project = makeProject({
      "src/films/render.ts": [
        'import "./model.test.js";',
        'import type { Fake } from "./fixtures/fake.js";',
        'export * from "./still-fixture.js";',
        'const run = () => import("./testing/loader.js");',
        'require("./test-support.cjs");',
        'type D = import("../../test/frame.js").Frame;',
        'import "./frame.spec.jsx";',
      ].join("\n"),
      "src/films/model.test.ts": "invalid = ;",
      "src/films/frame.spec.tsx": "invalid = ;",
      "src/films/fixtures/fake.ts": "invalid = ;",
      "src/films/still-fixture.ts": "invalid = ;",
      "src/films/testing/loader.ts": "invalid = ;",
      "src/films/test-support.cts": 'require("./testing/loader.js");',
      "test/frame.ts": "invalid = ;",
    });

    const { issues } = project.scan();

    assert.deepEqual(
      issues.map((item) => item.line),
      [1, 2, 3, 4, 5, 6, 7],
    );
    assert.ok(issues.every((item) => item.code === "test_import"));
  });

  await it("should leave assembly at the composition boundary and enforce additive host restrictions", () => {
    using project = makeProject({
      "src/composition/wire.public.ts": "export function wire() {}",
      "src/modules/schedule/service.ts":
        'import "../../composition/wire.public.js";\nimport "node:os";',
    });

    const { issues } = project.scan({
      restrict: ({ dependency }) =>
        dependency.specifier === "node:os" ? "Inject the hostname." : null,
    });

    assert.deepEqual(
      issues.map((item) => item.code),
      ["composition_import", "policy"],
    );
  });

  await it("should limit assembly and test exemptions to the intended caller", () => {
    using project = makeProject({
      "src/composition/start.ts":
        'import "../search/adapters/disk.js";\nimport "../search/query.js";',
      "src/search/adapters/disk.ts": "",
      "src/search/query.ts": "",
      "src/export/run.ts": 'import "../search/adapters/disk.js";\nimport "../../test/sample.js";',
      "scripts/replay.ts": 'import "../test/sample.js";',
      "test/sample.ts": "invalid = ;",
    });

    const { issues } = project.scan({
      isTool: (file) => file.startsWith("scripts/"),
      allowWiring: ({ to }) => Boolean(to?.file.includes("/adapters/")),
    });

    assert.deepEqual(
      issues.map((issue) => [issue.file, issue.line, issue.code]),
      [
        ["src/composition/start.ts", 2, "private_import"],
        ["src/export/run.ts", 1, "private_import"],
        ["src/export/run.ts", 2, "test_import"],
      ],
    );
  });

  await it("should let a bootstrap reach only the approved public composition entry", () => {
    using project = makeProject({
      "src/main.ts": 'import "./composition/start.public.js";\nimport "./composition/private.js";',
      "src/ui/render.ts": 'import "../composition/start.public.js";',
      "src/composition/start.public.ts": "export function start() {}",
      "src/composition/private.ts": "const token = 1;",
    });

    const { issues } = project.scan({ allowWiring: ({ from }) => from.file === "src/main.ts" });

    assert.deepEqual(
      issues.map(({ file, line, code }) => [file, line, code]),
      [
        ["src/main.ts", 2, "private_import"],
        ["src/ui/render.ts", 1, "composition_import"],
      ],
    );
  });

  await it("should still check tests, package boundaries and other composition roots on approved wiring", () => {
    using project = makeProject({
      ...makeWorkspace(),
      "apps/editor/src/composition/start.ts": [
        'import "../font/sample.test.js";',
        'import "../../../../packages/labels/src/labels/keys.js";',
        'import "../../other/start.js";',
      ].join("\n"),
      "apps/editor/src/font/sample.test.ts": "",
      "apps/editor/other/start.ts": "",
    });

    const { issues } = project.scan({
      wireServicesIn: ["apps/editor/src/composition", "apps/editor/other"],
      allowWiring: () => true,
    });

    assert.deepEqual(
      issues.map(({ line, code }) => [line, code]),
      [
        [1, "test_import"],
        [2, "package_boundary"],
        [3, "private_import"],
      ],
    );
  });

  await it("should retain cycles and application restrictions on an approved service", () => {
    using project = makeProject({
      "src/composition/main.public.ts": 'import "../catalog/service.js";',
      "src/catalog/service.ts": 'import "../composition/main.public.js";',
    });

    const { issues } = project.scan({
      allowWiring: () => true,
      restrict: ({ to }) =>
        to?.file === "src/catalog/service.ts" ? "This adapter is disabled." : null,
    });

    assert.deepEqual(
      issues.map(({ code }) => code),
      ["file_cycle", "policy"],
    );
  });
});

await describe("CommonJS entries", async () => {
  await it("should recognize static property assignments through both CommonJS export spellings", () => {
    using project = makeProject({
      "src/labels/read.cjs": "exports.title = 'hello';",
      "src/labels/contract.cjs": [
        'const lib = require("./read.cjs");',
        'module["exports"].title = lib.title;',
        'module . exports["label"] = lib.title;',
        "exports.name = lib.title;",
        "exports.read = function read() { return lib.title; };",
      ].join("\n"),
    });

    const { issues } = project.scan();

    assert.deepEqual(
      issues.map(({ line }) => line),
      [2, 3, 4],
    );
    assert.ok(issues.every(({ code }) => code === "public_forward"));
  });
});
