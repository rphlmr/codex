import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeProject, makeWorkspace } from "../../test/project/fixture.ts";
import { defineProject, discoverProject } from "../definitions/project.public.ts";
import { runtime } from "../examples/runtime.ts";
import { describeDiscovery } from "./output.ts";

const client = "src/shop/entry.client.tsx";
const server = "src/shop/load.server.ts";

await describe("decisions before writing project rules", async () => {
  await it("uses the same evidence for a clean project with and without a runtime rule", () => {
    using app = makeProject({
      "tsconfig.json": JSON.stringify({
        compilerOptions: { paths: { "shop/*": ["./src/shop/*"] } },
      }),
      ".format.cjs": "",
      "src/shop/contract.ts": "",
      [client]: 'import type { Order } from "shop/load.server";',
      [server]: "export type Order = string;",
    });
    const options = { root: app.root };
    const open = defineProject({});
    const guarded = defineProject({ rules: [runtime] });
    const current = open.discover(options);
    assert.deepEqual(current, guarded.discover(options));
    assert.deepEqual(current.priorities, []);
    assert.deepEqual(current.baseline.entries, []);
    assert.deepEqual(
      current.decisions.map((item) => item.topic),
      ["ownership", "resolution", "runtime", "lint"],
    );

    const [layout, alias, pair] = current.decisions;
    assert.ok(layout?.topic === "ownership");
    assert.equal(layout.source.file, "src/shop/contract.ts");
    assert.equal(layout.consumer, null);
    assert.ok(alias?.topic === "resolution");
    assert.equal(alias.dependency.specifier, "shop/load.server");
    assert.equal(alias.dependency.target, server);
    assert.equal(alias.dependency.phase, "type");
    assert.ok(pair?.topic === "runtime");
    assert.deepEqual([pair.client, pair.server, pair.owner], [client, server, "src/shop"]);
    assert.equal(current.report.dependencies.length, 1);

    app.write(client, 'import "shop/load.server";');
    assert.deepEqual(open.inspect(options).issues, []);
    assert.equal(guarded.inspect(options).issues[0]?.code, "restricted_import");
  });

  await it("asks about the exact startup pair without granting access to a neighbor", () => {
    const from = "src/composition/start.ts";
    const to = "src/catalog/service.ts";
    const source = 'import "../catalog/service.js";';
    using app = makeProject({ [from]: source, [to]: "" });
    const options = { root: app.root };
    const current = defineProject({}).discover(options);
    const question = current.decisions.find((d) => d.topic === "ownership");
    assert.equal(question?.remedy, "allow_wiring");
    assert.equal(question.consumer, from);
    assert.equal(question.source.file, to);
    assert.match(question.check, /allowWiring/);
    assert.match(current.priorities[0]?.advice ?? "", /allowWiring/);

    const approved = defineProject({ allowWiring: [{ from, to }] });
    assert.deepEqual(approved.discover(options).report.issues, []);
    const neighbor = "src/composition/other.ts";
    app.write(neighbor, source);
    const next = approved.discover(options);
    assert.equal(next.report.issues.length, 1);
    assert.equal(next.decisions.find((d) => d.topic === "ownership")?.consumer, neighbor);
  });

  await it("keeps startup approvals separate from feature callers of the same private service", () => {
    const load = 'import "../catalog/service.js";';
    const startup = "src/composition/start.ts";
    const caller = "src/shop/shop.ts";
    using app = makeProject({ [startup]: load, [caller]: load, "src/catalog/service.ts": "" });
    const current = defineProject({}).discover({ root: app.root });

    assert.equal(current.baseline.entries.length, 2);
    assert.equal(current.priorities.length, 2);
    assert.match(
      current.priorities.find((item) => item.files.includes(startup))?.advice ?? "",
      /allowWiring/,
    );
    const feature = current.priorities.find((item) => item.files.includes(caller));
    assert.deepEqual(feature?.files, [caller]);
    assert.match(feature.advice, /public entry/);
    assert.doesNotMatch(feature.advice, /allowWiring/);
  });

  await it("shows a real workspace export separately from the owner's public file convention", () => {
    using app = makeProject(makeWorkspace());
    const current = defineProject({}).discover({ root: app.root });
    const resolution = current.decisions.find((d) => d.topic === "resolution");
    assert.ok(resolution);
    assert.equal(resolution.dependency.specifier, "@studio/labels");
    assert.equal(resolution.dependency.resolution, "package_export");
    assert.equal(resolution.dependency.target, "packages/labels/src/labels/api.ts");
    assert.equal(
      current.report.sources.find((s) => s.file === resolution.dependency.target)?.role,
      "internal",
    );
    assert.deepEqual(current.report.issues, []);
  });

  await it("uses the private import as the ownership example and excludes externals from local resolutions", () => {
    using app = makeProject({
      ".format.cjs": "",
      "src/shop/contract.ts": "",
      [client]: 'import "elsewhere";\nimport "../catalog/db.js";',
      "src/catalog/db.ts": "",
    });
    const current = defineProject({}).discover({ root: app.root });
    const [ownership] = current.decisions;
    assert.ok(ownership?.topic === "ownership");
    assert.equal(ownership.consumer, client);
    assert.equal(ownership.source.file, "src/catalog/db.ts");
    assert.equal(ownership.source.owner, "src/catalog");
    assert.equal(
      current.decisions.some((d) => d.topic === "resolution"),
      false,
    );
  });

  await it("never pairs examples across workspaces, owners, tools, test fixtures or unowned files", () => {
    using app = makeProject({
      "package.json": JSON.stringify({ workspaces: ["apps/*"] }),
      "apps/a/package.json": JSON.stringify({ name: "a" }),
      "apps/b/package.json": JSON.stringify({ name: "b" }),
      "apps/a/entry.client.mjs": "",
      "apps/b/load.server.cts": "",
      "apps/a/load.server-utils.ts": "",
      "apps/a/view.server.test.ts": "",
      "apps/a/tests/load.server.ts": "",
      "apps/a/tools/load.server.ts": "",
      "shared/load.server.ts": "",
      "shared/entry.client.ts": "",
      [server]: "",
    });
    const policy = {
      owner: (file: string) =>
        file.startsWith("shared/") ? null : file.startsWith("apps/") ? "ui" : "shop",
      isTool: (file: string) => file.includes("/tools/"),
    };
    const options = { root: app.root };
    const before = discoverProject(policy, options);
    assert.equal(
      before.decisions.some((item) => item.topic === "runtime"),
      false,
    );
    app.write("apps/a/load.server.cts", "");
    app.write("apps/a/other.server.ts", "");
    const current = discoverProject(policy, options);
    const pairs = current.decisions.filter((item) => item.topic === "runtime");
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0]?.client, "apps/a/entry.client.mjs");
    assert.equal(pairs[0]?.server, "apps/a/load.server.cts");
    assert.equal(current.report.dependencies.length, 0);
  });

  await it("keeps every candidate in matching workspaces and owners without guessing the actual imports", () => {
    const apps = ["admin", "shop"];
    using app = makeProject({
      "package.json": JSON.stringify({ workspaces: ["apps/*"] }),
      "apps/admin/package.json": JSON.stringify({ name: "admin" }),
      "apps/shop/package.json": JSON.stringify({ name: "shop" }),
      "apps/other/entry.client.ts": "",
      "apps/shop/api.server.test.ts": "",
      "apps/admin/ui.test.ts": "",
      ...Object.fromEntries(
        apps.flatMap((name) =>
          ["entry.client.ts", "widget.client.jsx", "api.server.mts", "load.server.cts"].map(
            (file) => [`apps/${name}/${file}`, ""],
          ),
        ),
      ),
    });
    const current = discoverProject({ owner: () => "ui" }, { root: app.root });
    const decision = current.decisions.find((item) => item.topic === "runtime");
    assert.ok(decision);
    assert.deepEqual(
      decision.groups,
      apps.map((name) => ({
        workspace: `apps/${name}`,
        owner: "ui",
        clients: [`apps/${name}/entry.client.ts`, `apps/${name}/widget.client.jsx`],
        servers: [`apps/${name}/api.server.mts`, `apps/${name}/load.server.cts`],
      })),
    );
    assert.deepEqual(current.report.dependencies, []);
    assert.deepEqual(current.baseline.entries, []);
    const text = describeDiscovery(current).join("\n");
    for (const name of apps) {
      assert.ok(text.includes(`apps/${name}/entry.client.ts`));
    }
    assert.match(text, /each app.*testAdoption/);
  });

  await it("bounds text output while keeping every group and source path in JSON", () => {
    const paths = Array.from({ length: 8 }, (_, i) => `src/area-${i}`);
    using app = makeProject(
      Object.fromEntries(
        paths.flatMap((path) =>
          ["main.client.ts", "a.server.ts", "b.server.ts", "c.server.ts"].map((file) => [
            `${path}/${file}`,
            "",
          ]),
        ),
      ),
    );
    const current = defineProject({}).discover({ root: app.root });
    const decision = current.decisions.find((item) => item.topic === "runtime");
    assert.equal(decision?.groups.length, 8);
    assert.equal(decision.groups.at(-1)?.servers.length, 3);
    const text = describeDiscovery(current).join("\n");
    assert.match(text, /2 more groups in --json/);
    assert.match(text, /\+1 in --json/);
  });

  await it("counts only parser-confirmed directives and never saves unchecked comments as debt", () => {
    using app = makeProject({
      [client]: [
        'const text = "// eslint-disable-next-line";',
        "const jsx = <span>// eslint-disable</span>;",
        "/* Example: // oxlint-disable */",
        "// oxlint-disable-next-line no-console",
        "render(); // eslint-disable-line private-rule",
      ].join("\n"),
      [server]: "/*eslint-disable*/",
      "src/shop/other.test.ts": "// eslint-disable",
    });
    const options = { root: app.root };
    for (const project of [defineProject({}), defineProject({ coding: { maxParameters: 2 } })]) {
      const current = project.discover(options);
      const lint = current.decisions.find((d) => d.topic === "lint");
      assert.deepEqual(current.report, project.inspect(options));
      assert.deepEqual(current.baseline.entries, []);
      assert.deepEqual(current.observations, []);
      assert.deepEqual(current.priorities, []);
      assert.equal(lint?.directives, 3);
      assert.equal(lint.unchecked, 3);
      assert.deepEqual(lint.firstUnchecked, { file: client, line: 4, column: 1 });
      assert.doesNotMatch(JSON.stringify(current), /private-rule|oxlint-disable/);
    }

    const enabled = defineProject({ coding: { noLintDisable: true } }).discover(options);
    const all = enabled.decisions.find((d) => d.topic === "lint");
    assert.equal(enabled.coding.noLintDisable, 2);
    assert.equal(enabled.baseline.entries.length, 3);
    assert.equal(all?.directives, 3);
    assert.equal(all.unchecked, 0);
    assert.equal(all.firstUnchecked, null);

    const some = discoverProject(
      {
        rules: { noLintDisable: true },
        overrides: [{ files: [server], rules: { noLintDisable: false } }],
      },
      options,
    );
    const partial = some.decisions.find((d) => d.topic === "lint");
    assert.equal(some.coding.noLintDisable, 1);
    assert.equal(some.baseline.entries.length, 2);
    assert.equal(partial?.directives, 3);
    assert.equal(partial.unchecked, 1);
    assert.deepEqual(partial.firstUnchecked, { file: server, line: 1, column: 1 });
  });
});
