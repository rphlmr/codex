import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeProject } from "../../test/project/fixture.ts";
import { defineProject } from "../definitions/project.public.ts";
import { compareBaseline, formatBaseline } from "./compare.public.ts";

const project = defineProject({});

await describe("whole-project discovery", async () => {
  await it("should explain the observed layout and recurring imports without inferring access", () => {
    let calls = 0;
    const configured = defineProject(() => {
      calls++;
      return {};
    });
    using app = makeProject({
      "src/cart/item.ts": 'import "../catalog/query.js";',
      "src/cart/item.test.ts": 'import "../catalog/query.js";',
      "src/catalog/query.ts": "export {};",
      "src/catalog/contract.ts": "export const total = 1;",
      "src/orders/list.ts": 'import "../catalog/query.js";',
      "shared.ts": "export {};",
    });
    const current = configured.discover({ root: app.root });
    assert.equal(calls, 1);
    assert.deepEqual(current.report, configured.inspect({ root: app.root }));
    assert.equal(current.report.issues.length, 2);
    assert.equal(current.areas.find(({ owner }) => owner === null)?.files, 1);
    assert.deepEqual(current.areas.find(({ owner }) => owner === "src/catalog")?.entries, [
      "src/catalog/contract.ts",
    ]);
    assert.deepEqual(current.areas.find(({ owner }) => owner === "src/cart")?.dependencies, [
      "src/catalog",
    ]);
    assert.equal(current.areas.find(({ owner }) => owner === "src/cart")?.files, 1);
    const [group] = current.priorities;
    assert.equal(group?.code, "private_import");
    assert.equal(group?.subject, "src/catalog/query.ts");
    assert.equal(group?.count, 2);
    assert.deepEqual(group?.files, ["src/cart/item.ts", "src/orders/list.ts"]);
    const selected = { root: app.root, scope: ["src/cart"] };

    assert.throws(() => configured.discover(selected), /whole project/);
    assert.throws(
      () => configured.discover({ root: app.root, signal: AbortSignal.abort() }),
      /abort/i,
    );
  });

  await it("should show which optional checks run even on clean files without repeating selectors", () => {
    using app = makeProject({
      "src/cart/item.ts": "",
      "src/cart/item.test.ts": "",
      "src/catalog/query.ts": "",
    });
    let calls = 0;
    const configured = defineProject({
      coding: {
        noLintDisable: true,
        maxParameters: 0,
        explicitMembers: ["defineMenu"],
        kebabCasePaths: ({ file }) => {
          calls++;
          return file.startsWith("src/catalog/");
        },
      },
    });
    const first = configured.discover({ root: app.root });
    assert.equal(calls, 2);
    assert.deepEqual(first.coding, {
      noLintDisable: 2,
      maxParameters: 2,
      kebabCasePaths: 1,
      explicitMembers: 2,
    });
    const omitted = project.discover({ root: app.root });
    assert.deepEqual(omitted.coding, {
      noLintDisable: 0,
      maxParameters: 0,
      kebabCasePaths: 0,
      explicitMembers: 0,
    });
    const disabled = defineProject({ coding: { noLintDisable: false, maxParameters: false } });
    assert.deepEqual(disabled.discover({ root: app.root }).coding, omitted.coding);
    assert.deepEqual(first.baseline, omitted.baseline);
    assert.deepEqual(first.report, omitted.report);
  });

  await it("should retain the strict reviews and never count them as approved debt", () => {
    const file = "src/theme/load.ts";
    const policy = defineProject({
      conventions: {
        reviewDynamicImports: [
          { file, kind: "import", reason: "Verify which theme was selected." },
        ],
      },
    });
    using app = makeProject({ [file]: "void import(theme);" });
    const current = policy.discover({ root: app.root });
    assert.equal(current.report.reviews[0]?.code, "dynamic_import");
    assert.equal(current.observations.length, 0);
    app.write(file, "void import(theme);\nvoid import(next);");
    const result = compareBaseline({
      current: policy.discover({ root: app.root }),
      baseline: current.baseline,
    });
    assert.equal(result.added.length, 2);
    assert.equal(result.added[0]?.entry.code, "dynamic_import");
  });

  await it("should check cyclic imports even when the representative path stays unchanged", () => {
    const a = "src/shop/a.ts";
    const b = "src/shop/b.ts";
    const c = "src/shop/c.ts";
    const hub = 'import "./a.js";';
    const initial = 'import "./b.js";\nimport "./c.js";';
    using app = makeProject({ [a]: initial, [b]: hub, [c]: hub });
    const original = project.discover({ root: app.root });
    assert.equal(original.report.issues.length, 1);
    assert.equal(original.observations.length, 4);
    assert.equal(original.priorities[0]?.subject, a);
    assert.equal(original.priorities[0]?.count, 2);

    app.write(c, `import "./b.js";\n${hub}`);
    app.write(b, `${hub}\nimport "./c.js";`);
    const nested = project.discover({ root: app.root });
    assert.equal(nested.report.issues.length, 1);
    const more = compareBaseline({ current: nested, baseline: original.baseline });
    assert.deepEqual(
      more.added
        .map(({ file, entry }) => [file, entry.target] as const)
        .toSorted(([left], [right]) => left.localeCompare(right)),
      [
        [b, c],
        [c, b],
      ],
    );

    app.write(c, "export {};");
    app.write(b, hub);
    const partial = project.discover({ root: app.root });
    const less = compareBaseline({ current: partial, baseline: original.baseline });
    assert.equal(partial.report.issues.length, 1);
    assert.equal(less.status, "stale");
    assert.equal(less.retired.length, 2);
    assert.equal(
      compareBaseline({ current: original, baseline: partial.baseline }).added.length,
      2,
    );
  });

  await it("should retain repeated imports, a change of phase and a separate cycle between owners", () => {
    const a = "src/cart/use.ts";
    const b = "src/catalog/use.ts";
    const load = 'import "../catalog/contract.js";';
    using app = makeProject({
      [a]: load,
      [b]: 'import type { Item } from "../cart/contract.js";',
      "src/cart/contract.ts": "export type Item = string;",
      "src/catalog/contract.ts": "export {};",
    });
    const original = project.discover({ root: app.root });
    assert.deepEqual(
      original.report.issues.map(({ code }) => code),
      ["owner_cycle"],
    );
    assert.equal(original.baseline.entries.length, 2);
    app.write(a, `${load}\n${load}`);
    app.write(b, 'import "../cart/contract.js";');
    const current = project.discover({ root: app.root });
    assert.equal(current.report.issues[0]?.phase, "runtime");
    const result = compareBaseline({ current, baseline: original.baseline });
    assert.equal(result.added.length, 2);
    assert.equal(result.retired.length, 1);
    assert.ok(
      result.added.every(({ entry }) => entry.code === "owner_cycle" && entry.phase === "runtime"),
    );
  });

  await it("should follow shared re-exports and remember the route of a projected owner edge", () => {
    const consumer = "src/cart/use.ts";
    const relay = 'export { count } from "./src/catalog/contract.js";';
    using app = makeProject({
      [consumer]: 'import { count } from "../../relay.js";',
      "src/cart/contract.ts": "export const item = 1;",
      "src/catalog/contract.ts": "export const count = 2;",
      "src/catalog/use.ts": 'import "../cart/contract.js";',
      "relay.ts": relay,
      "another.ts": relay,
    });
    const original = project.discover({ root: app.root });
    const link = original.baseline.entries.find(
      (entry) => entry.code === "owner_cycle" && entry.file === consumer,
    );
    assert.ok(link && link.code === "owner_cycle");
    assert.deepEqual(link.via, ["relay.ts"]);
    app.write(consumer, 'import { count } from "../../another.js";');
    const current = project.discover({ root: app.root });
    const changed = compareBaseline({ current, baseline: original.baseline });
    assert.equal(changed.added[0]?.entry.code, "owner_cycle");
    assert.equal(changed.retired.length, 1);
  });

  await it("should distinguish a public alias change even at the same line and target", () => {
    const entry = "src/shop/contract.ts";
    using app = makeProject({
      [entry]: 'export { load } from "./storage.js";',
      "src/shop/storage.ts": "export const load = 1, save = 2;",
    });
    const original = project.discover({ root: app.root });
    assert.doesNotMatch(formatBaseline(original.baseline), /load/);
    app.write(entry, 'export { save } from "./storage.js";');
    const current = project.discover({ root: app.root });
    const changed = compareBaseline({ current, baseline: original.baseline });
    assert.equal(changed.added[0]?.entry.code, "public_forward");
  });

  await it("should attach a mixed import to the exact runtime or type edge at that position", () => {
    using app = makeProject({
      "package.json": JSON.stringify({
        type: "module",
        imports: { "#fees": { types: "./src/fees/row.ts", import: "./src/fees/contract.ts" } },
      }),
      "src/fees/row.ts": "export interface Fee {}",
      "src/fees/contract.ts": "export const rate = 1;",
      "src/orders/use.ts": 'import { type Fee, rate } from "#fees";',
    });
    const current = project.discover({ root: app.root });
    assert.deepEqual(current.report, project.inspect({ root: app.root }));
    assert.equal(current.report.dependencies.length, 2);
    assert.deepEqual(current.baseline.entries, [
      {
        code: "private_import",
        file: "src/orders/use.ts",
        target: "src/fees/row.ts",
        dependency: { specifier: "#fees", phase: "type" },
        remedy: "use_contract",
      },
    ]);
  });

  await it("should track resolved bindings when an exported name stays the same", () => {
    const entry = "src/store/contract.ts";
    using app = makeProject({
      "src/store/a.ts": "export const load = 1;",
      "src/store/b.ts": "export const load = 2;",
    });

    for (const expression of [
      "export { load };",
      "export const fetch = load;",
      "export default load;",
    ]) {
      app.write(entry, `import { load } from "./a.js"; ${expression}`);
      const original = project.discover({ root: app.root });
      app.write(entry, `import { load } from "./b.js"; ${expression}`);
      const current = project.discover({ root: app.root });
      const result = compareBaseline({ current, baseline: original.baseline });
      assert.equal(result.status, "regression", expression);
      assert.equal(result.added.length, 1);
      assert.equal(result.retired.length, 1);
    }
  });

  await it("should allow a partial repair of a named re-export and count only the forbidden names", () => {
    const entry = "src/shop/contract.ts";
    const policy = defineProject({
      conventions: { allowReexports: [{ entry, from: "src/shop/data.ts", members: ["label"] }] },
    });
    using app = makeProject({
      [entry]: 'export { load, save, label } from "./data.js";',
      "src/shop/data.ts": "export const load = 1, save = 2, label = 3;",
    });
    const first = policy.discover({ root: app.root });
    assert.equal(first.report.issues.length, 1);
    assert.equal(first.observations.length, 2);
    app.write(entry, 'export { label, load } from "./data.js";');
    const reduced = policy.discover({ root: app.root });
    const result = compareBaseline({ current: reduced, baseline: first.baseline });
    assert.equal(result.status, "stale");
    assert.equal(result.retired.length, 1);
    assert.equal(compareBaseline({ current: first, baseline: reduced.baseline }).added.length, 1);
  });

  await it("should stabilize explicit local build outputs while retaining the two native diagnostic codes", () => {
    const consumer = "apps/site/server.ts";
    const output = "apps/site/build/server.js";
    using app = makeProject({
      "package.json": JSON.stringify({ workspaces: ["apps/*"] }),
      "apps/site/package.json": JSON.stringify({ name: "site" }),
      [consumer]: 'import "./build/server.js";',
    });
    const missing = project.discover({ root: app.root });
    assert.deepEqual(
      missing.report.issues.map(({ code }) => code),
      ["unresolved_import"],
    );
    assert.equal(missing.baseline.entries[0]?.code, "generated_import");
    app.write(output, "export {};");
    const built = project.discover({ root: app.root });
    assert.deepEqual(
      built.report.issues.map(({ code }) => code),
      ["outside_project"],
    );
    assert.equal(compareBaseline({ current: built, baseline: missing.baseline }).status, "clean");
    app.write(consumer, 'import "./build/other.js";');
    const other = project.discover({ root: app.root });
    assert.equal(
      compareBaseline({ current: other, baseline: missing.baseline }).status,
      "regression",
    );

    for (const specifier of [
      "../../build/entry.js",
      "../other/build/server.js",
      "./src/build/server.js",
      "./build/server.ts",
      "./build/script",
      "./build/../src/real.js",
      "./other.js",
    ]) {
      app.write(consumer, `import "${specifier}";`);
      const changed = project.discover({ root: app.root });
      assert.equal(changed.baseline.entries.length, 1, specifier);
      assert.equal(changed.baseline.entries[0]?.code, changed.report.issues[0]?.code, specifier);
      assert.equal(
        compareBaseline({ current: changed, baseline: missing.baseline }).status,
        "regression",
        specifier,
      );
    }
  });
});
