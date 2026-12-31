import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeImport, makeSource } from "../../test/definitions/fixture.ts";
import { makeProject } from "../../test/project/fixture.ts";
import { defineProject } from "./project.public.ts";
import { defineRules } from "./rules.public.ts";
import { files, imports, moduleRef } from "./selectors.public.ts";

await describe("import conditions", async () => {
  await it("should match the indexed server file predicate across aliases, omitted files and mixed imports", () => {
    const source = makeSource({ file: "src/cart/entry.client.tsx" });
    const target = makeSource({ file: "src/cart/load.server.ts" });
    const selected = imports({
      from: files({ basename: "entry.client.tsx" }),
      to: files({ endsWith: [".server.ts", ".server.tsx"] }),
      phase: "runtime",
    });
    const selections = [
      { name: "Order", phase: "type" },
      { name: "load", phase: "runtime" },
    ] as const;
    const mixed = makeImport({
      from: source,
      to: target,
      dependency: { specifier: "cart/load", selections },
    });
    const edges = [
      mixed,
      makeImport({ from: source, to: target, dependency: { phase: "type" } }),
      makeImport({
        from: source,
        dependency: { resolution: "missing", specifier: "./load.server.ts" },
      }),
      makeImport({ from: source, dependency: { resolution: "outside", target: target.file } }),
      makeImport({ from: source, to: makeSource({ file: "src/cart/server.ts" }) }),
      makeImport({ from: source, to: makeSource({ file: "src/cart/view.server.tsx" }) }),
      makeImport({ from: makeSource({ file: "src/cart/not-entry.client.tsx" }), to: target }),
    ];

    const expected = edges.map(
      ({ from, to, dependency }) =>
        from.file.split("/").at(-1) === "entry.client.tsx" &&
        dependency.phase === "runtime" &&
        to !== null &&
        /\.server\.tsx?$/.test(to.file),
    );
    assert.deepEqual(expected, [true, false, false, false, false, true, false]);
    assert.deepEqual(edges.map(selected), expected);
  });

  await it("distinguishes an exact name, package family, strict subpath and Node builtin", () => {
    const exact = imports({ specifier: "@shop/data" });
    const family = imports({ packages: ["@shop/data", "shipping"] });
    const subpath = imports({ specifierUnder: "@shop/data" });
    const builtin = imports({ builtin: true });

    for (const [specifier, expected] of [
      ["@shop/data", [true, true, false, false]],
      ["@shop/data/sql", [false, true, true, false]],
      ["@shop/data-old/sql", [false, false, false, false]],
      ["shipping/delivery", [false, true, false, false]],
      ["shipping-old", [false, false, false, false]],
      ["node:fs/promises", [false, false, false, true]],
      ["fs", [false, false, false, true]],
      ["fs-extra", [false, false, false, false]],
      ["node:unknown", [false, false, false, false]],
    ] as const) {
      const edge = makeImport({ dependency: { specifier } });

      assert.deepEqual(
        [exact, family, subpath, builtin].map((check) => check(edge)),
        expected,
        specifier,
      );
    }
  });

  await it("keeps the raw specifier, path, resolution and indexed source independent", () => {
    const source = makeSource({ file: "src/inbox/mail.ts" });
    const toMail = imports({ to: files({ under: "src/inbox" }) });
    const path = imports({ targetPath: { only: [source.file] } });
    const noTarget = imports({ hasTarget: false });
    const raw = imports({ specifier: "src/inbox/mail.ts" });
    const outside = makeImport({ dependency: { target: source.file, resolution: "outside" } });
    const unknown = makeImport({ dependency: { specifier: source.file, resolution: "missing" } });
    const asset = makeImport({ dependency: { specifier: "./styles.css", resolution: "asset" } });
    const alias = makeImport({ to: source, dependency: { specifier: "@shop/notify" } });
    const redirected = makeImport({ to: makeSource(), dependency: { specifier: source.file } });

    assert.deepEqual([outside, unknown, asset, alias, redirected].map(toMail), [
      false,
      false,
      false,
      true,
      false,
    ]);
    assert.deepEqual([outside, unknown, asset, alias, redirected].map(path), [
      true,
      true,
      false,
      true,
      false,
    ]);
    assert.deepEqual([outside, unknown, asset, alias, redirected].map(noTarget), [
      false,
      true,
      true,
      false,
      false,
    ]);
    assert.deepEqual([outside, unknown, asset, alias, redirected].map(raw), [
      false,
      true,
      false,
      false,
      true,
    ]);
    assert.ok(imports({ resolution: "outside", targetPath: { under: "src" } })(outside));
    assert.ok(imports({ hasTarget: false, resolution: "asset" })(asset));
    assert.ok(
      !imports({ targetPath: { contains: "/inbox/" } })(
        makeImport({ dependency: { specifier: "inbox/a" } }),
      ),
    );
  });

  await it("checks normalized relative paths even for missing sources and local assets", () => {
    const matches = imports({ relativeUnder: "local/build" });

    for (const [specifier, expected] of [
      ["../../local/build", true],
      ["../../local/tmp/../build/icons.svg", true],
      ["../../local/build/../other.js", false],
      ["../../local/build-tools/app.js", false],
      ["local/build/icons.svg", false],
      ["@shop/build", false],
    ] as const) {
      assert.equal(
        matches(makeImport({ dependency: { specifier, target: "local/build/data.ts" } })),
        expected,
        specifier,
      );
    }
  });

  await it("does not exempt two unowned files or an external dependency as the same owner", () => {
    const same = imports({ owner: "same" });
    const different = imports({ owner: "different" });
    const restricted = imports({ except: [{ owner: "same" }] });
    const unowned = makeSource({ file: "bootstrap.ts", owner: null });
    const peer = makeSource({ file: "other.ts", owner: null });
    const owned = makeSource();

    for (const [from, to, matches] of [
      [unowned, peer, [false, false, true]],
      [owned, null, [false, false, true]],
      [owned, unowned, [false, true, true]],
      [unowned, owned, [false, true, true]],
      [owned, makeSource({ file: "src/cart/other.ts" }), [true, false, false]],
    ] as const) {
      const edge = makeImport({ from, to });

      assert.deepEqual([same(edge), different(edge), restricted(edge)], matches);
    }
  });

  await it("does not mistake an external dependency, root workspace or container for a named workspace", () => {
    const same = imports({ namedWorkspaces: "same" });
    const different = imports({ namedWorkspaces: "different" });
    const from = makeSource({ workspace: "apps/store" });

    for (const [workspace, expected] of [
      [null, [false, false]],
      ["", [false, false]],
      ["apps/store", [true, false]],
      ["packages/cart", [false, true]],
    ] as const) {
      const to = makeSource({ workspace });
      const edge = makeImport({ from, to });
      const back = makeImport({ from: to, to: from });

      assert.deepEqual([same(edge), different(edge)], expected);
      assert.deepEqual([same(back), different(back)], expected);
    }

    assert.ok(!same(makeImport({ from })));
    assert.ok(!different(makeImport({ from })));
  });

  await it("checks both directions while leaving undeclared imports to the built-in boundary", () => {
    const left = files({ under: "ui" });
    const right = files({ under: "api" });
    const crosses = imports({
      anyOf: [
        { from: left, to: right },
        { from: right, to: left },
      ],
      except: [
        { resolution: "undeclared" },
        imports({ namedWorkspaces: "different", except: [{ resolution: "package_export" }] }),
      ],
    });
    const ui = makeSource({ file: "ui/app.ts", workspace: "ui" });
    const api = makeSource({ file: "api/main.ts", workspace: "api" });
    const declared = { resolution: "package_export" } as const;

    assert.ok(crosses(makeImport({ from: ui, to: api, dependency: declared })));
    assert.ok(crosses(makeImport({ from: api, to: ui, dependency: declared })));
    assert.ok(!crosses(makeImport({ from: ui, to: ui, dependency: declared })));
    assert.ok(!crosses(makeImport({ from: ui, to: api })));
    assert.ok(crosses(makeImport({ from: ui, to: { ...api, workspace: "" } })));
    assert.ok(
      !crosses(
        makeImport({
          from: ui,
          to: { ...api, workspace: "" },
          dependency: { resolution: "undeclared" },
        }),
      ),
    );
  });

  await it("combines constraints before applying exceptions and preserves a second rule on the same edge", () => {
    using app = makeProject({
      "src/cart/run.ts": [
        'import type { Mail } from "@shop/mail";',
        'import { send as dispatch } from "@shop/mail";',
        'import { type send, show } from "@shop/mail";',
        'import { send } from "@shop/mail-extra";',
      ].join("\n"),
    });
    const rules = defineRules("forbid-import", {
      "cart/no-mail": {
        target: imports({
          from: files({ under: "src/cart" }),
          anyOf: [moduleRef("src/mail/api.public.ts", "@shop/mail"), { packages: ["other-mail"] }],
          except: [{ from: "src/cart/run.ts", phase: "type" }],
        }),
        members: ["send"],
        phase: "runtime",
        message: "Use a notifier.",
      },
      "cart/no-mail-type": {
        target: imports({ packages: ["@shop/mail"] }),
        phase: "type",
        message: "Use the local type.",
      },
    });
    const { issues } = defineProject({ rules: [rules] }).inspect({ root: app.root });

    assert.deepEqual(
      issues.map((issue) => [issue.line, "ruleId" in issue && issue.ruleId]),
      [
        [1, "cart/no-mail-type"],
        [2, "cart/no-mail"],
      ],
    );
  });
});
