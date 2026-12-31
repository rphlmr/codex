import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Rules } from "../rules/contract.ts";
import { codingPreset, makeProject } from "../../../test/project/fixture.ts";

await describe("loader and interface bindings", async () => {
  await it("should distinguish CommonJS loaders from shadowed functions", () => {
    using project = makeProject({
      "src/cart/main.cjs": [
        'require("../catalog/store.cjs");',
        '((require))("../catalog/store.cjs");',
        'function run(require) { require("../catalog/store.cjs"); }',
      ].join("\n"),
      "src/cart/local.mjs": 'const require = key => key; require("../catalog/store.cjs");',
      "src/catalog/store.cjs": "module.exports = 1;",
    });
    assert.deepEqual(
      project.scan().issues.map(({ file, line, code }) => [file, line, code]),
      [
        ["src/cart/main.cjs", 1, "private_import"],
        ["src/cart/main.cjs", 2, "private_import"],
      ],
    );
  });

  await it("should keep actual Node loaders and transparent TypeScript wrappers", () => {
    using project = makeProject({
      "src/cart/load.mts": [
        'import {createRequire as loader} from "node:module";',
        "const require = loader(import.meta.url);",
        'require("../catalog/store.cjs");',
      ].join("\n"),
      "src/cart/local.mts": [
        "function createRequire() { return (key:string) => key; }",
        "const require = createRequire();",
        'require("../catalog/store.cjs");',
      ].join("\n"),
      "src/cart/main.cts": '(require as typeof require)!("../catalog/store.cjs");',
      "src/catalog/store.cjs": "module.exports = 1;",
    });
    assert.deepEqual(
      project.scan().issues.map(({ file, code }) => [file, code]),
      [
        ["src/cart/load.mts", "private_import"],
        ["src/cart/main.cts", "private_import"],
      ],
    );
  });

  await it("should follow wrapped factories and ambient loaders without accepting local lookalikes", () => {
    const load = 'require("../catalog/store.cjs");';
    const cases = {
      "exported.mjs":
        'import { Module as NodeModule } from "node:module"; const require = NodeModule.createRequire(import.meta.url);',
      "renamed.mjs":
        'import { default as Module } from "node:module"; const require = Module.createRequire(import.meta.url);',
      "ambient.cts": "declare const require: NodeRequire;",
      "declared.cts": "declare function require(key: string): unknown;",
      "named.mts":
        'import {createRequire} from "node:module"; const require = ((createRequire)(import.meta.url) as NodeRequire);',
      "namespace.mjs":
        'import * as Module from "node:module"; const require = (Module.createRequire(import.meta.url));',
      "default.mjs":
        'import Module from "module"; const require = (Module).createRequire(import.meta.url);',
    };
    using project = makeProject({
      ...Object.fromEntries(
        Object.entries(cases).map(([name, prefix]) => [`src/cart/${name}`, `${prefix} ${load}`]),
      ),
      "src/cart/fake.mjs": `import Module from "other"; const require = Module.createRequire(import.meta.url); ${load}`,
      "src/catalog/store.cjs": "module.exports = 1;",
    });
    assert.deepEqual(
      project
        .scan()
        .issues.filter(({ code }) => code === "private_import")
        .map(({ file }) => file)
        .toSorted(),
      Object.keys(cases)
        .map((name) => `src/cart/${name}`)
        .toSorted(),
    );
  });

  await it("should keep runtime requires with an ambient global from a source file", () => {
    using project = makeProject({
      "src/cart/globals.ts": "export {}; declare global { var require: (id:string) => unknown; }",
      "src/cart/main.cjs": 'require("../catalog/store.cjs"); ((require))("../catalog/store.cjs");',
      "src/catalog/store.cjs": "module.exports = 1;",
    });
    assert.deepEqual(
      project.scan().issues.map(({ code }) => code),
      ["private_import", "private_import"],
    );
  });

  await it("should review all selected interface signature forms and block unrelated methods", () => {
    using project = makeProject({
      "src/bus/port.ts": [
        "interface Handlers {",
        "  start: (a:string, b:string, c:string) => void;",
        "  stop(a:string, b:string, c:string): void;",
        "  (a:string, b:string, c:string): void;",
        "  new (a:string, b:string, c:string): Handlers;",
        "  create: new (a:string, b:string, c:string) => Handlers;",
        "  base: abstract new (a:string, b:string, c:string) => Handlers;",
        "}",
        "interface Other { stop(a:string, b:string, c:string): void; }",
      ].join("\n"),
    });
    const { issues, reviews } = project.scan({
      rules: { maxParameters: 2, reviewInterface: (name) => name === "Handlers" },
    });
    assert.deepEqual(
      issues.map(({ line }) => line),
      [9],
    );
    assert.deepEqual(
      reviews.map(({ line }) => line),
      [2, 3, 4, 5, 6, 7],
    );
  });
});

await describe("global access", async () => {
  const rules = {
    globals: [
      {
        from: (source) => source.owner === "src/basket",
        names: ["fetch", "setTimeout", "navigator.sendBeacon", "WebSocket"],
        message: (name) => `Inject ${name}.`,
      },
    ],
  } satisfies Rules;

  await it("should trace direct effects, host aliases, destructuring and optional chains", () => {
    using project = makeProject({
      "src/basket/load.ts": [
        "const root = globalThis;",
        "const browser = (root.window as Window)!;",
        "const { setTimeout: later } = browser;",
        'browser?.["fetch"]("items");',
        'const connection = new WebSocket("wss://example.test");',
        "const device = root.navigator;",
        'device.sendBeacon("/counts");',
        "const methods = { fetch };",
        "const request = fetch;",
        'request("/list");',
      ].join("\n"),
      "src/network/client.ts": 'fetch("/list");',
    });

    assert.deepEqual(
      project.scan({ rules }).issues.map(({ line, message }) => [line, message]),
      [
        [3, "Inject setTimeout."],
        [4, "Inject fetch."],
        [5, "Inject WebSocket."],
        [7, "Inject navigator.sendBeacon."],
        [8, "Inject fetch."],
        [9, "Inject fetch."],
      ],
    );
    assert.deepEqual(project.scan({ rules, scope: ["src/network"] }).issues, []);
  });

  await it("should check default values in binding patterns even when a type import uses the same name", () => {
    using project = makeProject({
      "src/basket/start.ts": [
        "function refresh({ request = fetch }: Config) { return request(); }",
        "const { timeout = setTimeout } = options;",
        "function submit(fetch: Port) { const { send = fetch } = options; }",
        "const { fetch: local } = service;",
      ].join("\n"),
      "src/basket/request.ts": 'import type { fetch } from "types";\nfetch("/");',
    });

    const { issues } = project.scan({ rules });

    assert.deepEqual(
      issues.map(({ file, line }) => [file, line]),
      [
        ["src/basket/request.ts", 2],
        ["src/basket/start.ts", 1],
        ["src/basket/start.ts", 2],
      ],
    );
  });

  await it("should respect imports, local bindings, property names, erased types and cyclic aliases", () => {
    using project = makeProject({
      "src/basket/refresh.ts": [
        'import { read as fetch } from "library";',
        'const api = { fetch, setTimeout() {}, WebSocket: "local" };',
        'api["setTimeout"](); api.fetch(); fetch();',
        "function refresh(globalThis: Api) { const root = globalThis; root.fetch(); }",
        "function run() { if (ready) { var setTimeout = api.setTimeout; } setTimeout(); }",
        "function schedule(setTimeout: Port) { setTimeout(); }",
        "type Timer = typeof globalThis.setTimeout;",
        "type Channel = typeof WebSocket;",
        "type Queue = { setTimeout(): void };",
        "const first = second; const second = first; first.fetch();",
      ].join("\n"),
    });

    assert.deepEqual(project.scan({ rules }).issues, []);
  });

  await it("should check reserved globals and declarations without blocking unrelated objects", () => {
    using project = makeProject({
      "src/dashboard/view.ts": [
        "window.shellApi.log();",
        "const bound = globalThis.window;",
        "const { shellTheme: theme } = bound;",
        "declare const shellMenu: Menu; shellMenu.open();",
        "declare global { const shellStorage: Storage; }",
        "function render(model: View) { return model.shellApi; }",
        "const shellfish = 1;",
        'declare module "transport" { const shellApi: Shell; }',
        "declare namespace Helpers { const shellTheme: Theme; }",
      ].join("\n"),
    });

    const { issues } = project.scan({
      rules: { globals: [{ names: (name) => /^shell[A-Z]/.test(name) }] },
    });

    assert.deepEqual(
      issues.map(({ line }) => line),
      [1, 3, 4, 5],
    );
  });

  await it("should follow a host receiver captured in a binding pattern", () => {
    using project = makeProject({
      "src/basket/events.ts": [
        "const { navigator: device } = globalThis;",
        "device.sendBeacon('/count');",
        "const { window: { fetch: read } } = globalThis;",
        "const { navigator: local } = model;",
        "local.sendBeacon('/local');",
      ].join("\n"),
    });

    assert.deepEqual(
      project.scan({ rules }).issues.map(({ line }) => line),
      [2, 3],
    );
  });
});

await describe("function signatures", async () => {
  await it("should review just the handler methods that the actual constructor takes", () => {
    using project = makeProject({
      "src/cache/preview.ts": [
        "new Proxy({ compute(a, b, c) {} }, {});",
        "new Proxy(cache, { preview(a, b, c) {} });",
        "new Proxy(cache, { get: function read(target, key, receiver) {} });",
        "function local(Proxy: Factory) { new Proxy(cache, { get(a, b, c) {} }); }",
        'import { Writable as Sink } from "node:stream";',
        "new Sink({ write: function output(data, encoding, done) {} });",
        "new Sink({ helper: function write(a, b, c) {} });",
      ].join("\n"),
    });

    const { issues, reviews } = project.scan({ rules: codingPreset.rules });

    assert.deepEqual(
      issues.map(({ line }) => line),
      [1, 2, 4, 7],
    );
    assert.deepEqual(
      reviews.map(({ line }) => line),
      [3, 6],
    );
  });

  await it("should distinguish direct callbacks, decorated parameters and imported options from local code", () => {
    using project = makeProject({
      "src/shell/stream.ts": [
        'import { Transform as Pipe, Writable } from "node:stream";',
        "new Pipe({ transform(chunk, encoding, done) {} });",
        "new Pipe({ helper(a, b, c) {} });",
        "new Writable({ write: (chunk, encoding, done) => done() });",
        "function local(Pipe: Factory) { new Pipe({ transform(a, b, c) {} }); }",
        "class Route { run(@Get() req, @Get() user, @Get() res) {} }",
        "new Proxy(store, { get(target, key, receiver) {",
        "  function compute(a, b, c) { return a; }",
        "} });",
        "observe((item, index, list) => item);",
        "function save(this: Store, a: string, b: string) {}",
        "const execute = ({ a, b, c }: Input) => a;",
      ].join("\n"),
    });

    const { issues, reviews } = project.scan({ rules: codingPreset.rules });

    assert.deepEqual(
      issues.map(({ line }) => line),
      [3, 5, 8],
    );
    assert.deepEqual(
      reviews.map(({ line }) => line),
      [2, 4, 6, 7, 10],
    );
    assert.match(issues[2]?.message ?? "", /^compute takes 3 parameters/);
  });

  await it("should review inherited signatures and keep local function types blocking", () => {
    using project = makeProject({
      "src/bus/port.ts": [
        "type Decorate = <T>(a: object, b: string, c: TypedPropertyDescriptor<T>) => void;",
        "type Local = <T>(a: object, b: string, c: T) => void;",
        "interface Handlers { handle: (a: A, b: B, c: C) => void; }",
        "const write: typeof api.write = (a, b, c) => {};",
        "const send: Api['send'] = (a, b, c) => {};",
        "const log: NonNullable<Api['log']> = (a, b, c) => {};",
        "const save: Save = (a, b, c) => {};",
      ].join("\n"),
    });
    const { issues, reviews } = project.scan({
      rules: { ...codingPreset.rules, reviewInterface: (name) => name === "Handlers" },
    });

    assert.deepEqual(
      issues.map(({ line }) => line),
      [2, 7],
    );
    assert.deepEqual(
      reviews.map(({ line }) => line),
      [1, 3, 4, 5, 6],
    );
    assert.match(issues[0]?.message ?? "", /^Local takes/);
    assert.match(reviews[1]?.message ?? "", /^handle takes/);
  });
});

await describe("member and comment syntax", async () => {
  await it("should keep every invalid member in marked objects, including two on one line", () => {
    using project = makeProject({
      "src/news/contract.ts": [
        "const group = { [marker]: 1, send, getList: list, ...more, [key]: method };",
        "const other = { ...more, [key]: method };",
        "const extra = { [marker]: 2, BadName: 1, 'string': 2 };",
      ].join("\n"),
    });

    const { issues } = project.scan({ rules: { explicitMembers: ["marker"] } });

    assert.deepEqual(
      issues.map(({ code }) => code),
      Array(4).fill("explicit_members"),
    );
    assert.deepEqual(
      issues.map(({ line }) => line),
      [1, 1, 3, 3],
    );
    assert.notEqual(issues[0]?.column, issues[1]?.column);
  });

  await it("keeps each position in a block of directives and rejects lookalikes after the block", () => {
    const directives = Array.from({ length: 64 }, (_, index) =>
      index % 2 ? "// eslint-disable-next-line" : "/* oxlint-disable */",
    );
    using project = makeProject({
      "src/shop/view.tsx": [
        ...directives,
        'const note = "// eslint-disable-next-line";',
        "const label = <span>// oxlint-disable</span>;",
        "returnValue(); /*eslint-disable*/",
        ...directives,
      ].join("\n"),
    });
    const { issues } = project.scan({ rules: { noLintDisable: true } });

    assert.deepEqual(
      issues.map(({ line }) => line),
      [...directives.map((_, index) => index + 1), 67, ...directives.map((_, index) => index + 68)],
    );
  });

  await it("should recognize only real lint directives, including trailing and end-of-file comments", () => {
    using project = makeProject({
      "src/news/render.tsx": [
        'const label = "// eslint-disable-next-line";',
        "const sample = `/* oxlint-disable */`;",
        "const jsx = <span>// eslint-disable</span>;",
        "/* Example: // eslint-disable */",
        "// oxlint-disable-next-line no-console",
        "render(); // eslint-disable-line",
        "/*eslint-disable*/",
        "/* oxlint-disable no-undef */",
      ].join("\r\n"),
    });

    const { issues } = project.scan({ rules: { noLintDisable: true } });

    assert.deepEqual(
      issues.map(({ line, column }) => [line, column]),
      [
        [5, 1],
        [6, 11],
        [7, 1],
        [8, 1],
      ],
    );
  });
});
