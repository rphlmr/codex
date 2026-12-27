import assert from "node:assert/strict";
import { mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { makeProject, makeWorkspace } from "../../test/project/fixture.ts";
import { runtime } from "../examples/runtime.ts";
import { checkChange, sourceEdit } from "./adoption.ts";
import { inspectInventory } from "./inspection.ts";
import { defineProject, type Project } from "./project.public.ts";
import { defineRules } from "./rules.public.ts";
import { createFixture, testAdoption } from "./testing.public.ts";

type Change = Parameters<typeof sourceEdit>[0];

const client = "src/shop/entry.client.tsx";
const server = "src/shop/load.server.ts";
const shared = "src/shop/view.ts";
const serverImport = 'import "./load.server.js";';
const directive = "// eslint-disable-next-line no-console";
const runtimeEdge = { target: server, phase: "runtime" } as const;
const reject = { code: "restricted_import", ruleId: "browser/no-server", ...runtimeEdge } as const;
const banned = { file: client, append: serverImport, expect: { reject } };
const lint = { reject: { code: "lint_disable" } } as const;
const files = { [client]: "", [server]: "export type Order = string;", [shared]: "" };

function checkout(root: string, project: Project) {
  const scan = { project, options: { root }, mode: "baseline" as const };
  const before = inspectInventory(scan);

  return (change: Change) => {
    const after = inspectInventory({ ...scan, edit: sourceEdit(change) });
    checkChange({ change, before, after });
    return after;
  };
}

await describe("checking a policy against the checkout", async () => {
  await it("uses the real Git inventory and compiler options without changing a file or reading a baseline", () => {
    const config = JSON.stringify({ compilerOptions: { paths: { "shop/*": ["./src/shop/*"] } } });
    using app = createFixture({
      inventory: "git",
      files: { ...files, "tsconfig.json": config, "architecture.baseline.json": "invalid" },
    });
    const project = defineProject({ inventory: { source: "git" }, rules: [runtime] });
    const probe = checkout(app.root, project);
    const change = { ...banned, append: 'import "shop/load.server";' };
    const after = probe(change);
    assert.deepEqual(
      after.report.issues.map((issue) => issue.code),
      ["restricted_import"],
    );
    probe({
      file: client,
      append: 'import type { Order } from "shop/load.server";',
      expect: { allow: { target: server, phase: "type" } },
    });
    assert.equal(readFileSync(join(app.root, client), "utf8"), "");
    assert.equal(readFileSync(join(app.root, "architecture.baseline.json"), "utf8"), "invalid");
    assert.deepEqual(project.inspect({ root: app.root }).issues, []);
    // @ts-expect-error Inspection never accepts a source edit.
    assert.throws(() => project.inspect({ root: app.root, edit: sourceEdit(change) }), /edit/);
  });

  await it("requires a fresh local edge with the requested phase, target and rule", () => {
    using app = makeProject({ ...files, [client]: serverImport });
    const probe = checkout(app.root, defineProject({ rules: [runtime] }));
    probe(banned);
    assert.throws(() => probe({ ...banned, append: "export {};" }), /Found none/);
    assert.throws(
      () => probe({ ...banned, append: 'import "bad-alias/load.server";' }),
      /external/,
    );
    assert.throws(() => probe({ ...banned, append: 'import "./view.js";' }), /view\.js/);
    assert.throws(
      () => probe({ ...banned, append: 'import type { Order } from "./load.server.js";' }),
      /type\/source/,
    );
    assert.throws(
      () => probe({ ...banned, expect: { reject: { ...reject, ruleId: "wrong" } } }),
      /browser\/no-server/,
    );
    assert.throws(() => probe({ ...banned, expect: { allow: runtimeEdge } }), /restricted_import/);
    assert.throws(
      () => probe({ ...banned, expect: { allow: { target: server, phase: "type" } } }),
      /runtime\/source/,
    );
    assert.throws(
      () => probe({ ...banned, append: "export {};", expect: { allow: runtimeEdge } }),
      /Found none/,
    );
    assert.throws(
      () => probe({ ...banned, append: 'import "alias";', expect: { allow: runtimeEdge } }),
      /external/,
    );
  });

  await it("fails when a rule is absent or masks a private import", () => {
    const target = "src/catalog/load.server.ts";
    using app = makeProject({ ...files, [target]: "" });
    const open = checkout(app.root, defineProject({}));
    assert.throws(() => open(banned), /Added none/);
    const restrict = checkout(app.root, defineProject({ rules: [runtime] }));
    assert.throws(
      () =>
        restrict({
          file: client,
          append: 'import "../catalog/load.server.js";',
          expect: { reject: { ...reject, target } },
        }),
      /private_import/,
    );
  });

  await it("rejects a repair that trades two cycle edges for one private import", () => {
    const file = "src/shop/view.ts";
    const barrel = "src/shop/index.ts";
    const from = 'import "./index.js";';
    const cycle = { code: "file_cycle", target: barrel, phase: "runtime" } as const;
    const target = "src/common/format.ts";
    using app = makeProject({ [file]: from, [barrel]: 'import "./view.js";', [target]: "" });
    const probe = checkout(app.root, defineProject({}));
    assert.throws(
      () =>
        probe({
          file,
          replace: [from, 'import "../common/format.js";'],
          expect: { repair: cycle, resolvesTo: { target, phase: "runtime" } },
        }),
      /repair introduced.*private_import/,
    );
  });

  await it("requires the specific edge to retire, a real replacement and no new manual review", () => {
    const file = "src/shop/card.ts";
    const barrel = "src/shop/index.ts";
    const from = 'import "./index.js";';
    const to = 'import "./view.js";';
    const repair = { code: "file_cycle", target: barrel, phase: "runtime" } as const;
    const resolvesTo = { target: shared, phase: "runtime" } as const;
    const change = { file, replace: [from, to], expect: { repair, resolvesTo } } as const;
    using app = makeProject({ ...files, [file]: from, [barrel]: 'import "./card.js";' });
    const probe = checkout(app.root, defineProject({}));
    assert.equal(probe(change).baseline.entries.length, 0);
    assert.throws(
      () => probe({ ...change, replace: [from, 'import "unknown/format";'] }),
      /external/,
    );
    assert.throws(() => probe({ ...change, replace: [from, ""] }), /Found none/);
    assert.throws(
      () =>
        probe({ ...change, expect: { repair: { ...repair, code: "owner_cycle" }, resolvesTo } }),
      /Expected to retire/,
    );
    assert.throws(() => probe({ ...change, expect: { allow: resolvesTo } }), /Retired.*file_cycle/);
    const reviewed = checkout(
      app.root,
      defineProject({
        conventions: {
          reviewDynamicImports: [{ file, kind: "import", reason: "Verify the bundle." }],
        },
      }),
    );
    assert.throws(
      () => reviewed({ ...change, replace: [from, `${to} import(path);`] }),
      /manual reviews/,
    );
  });

  await it("preserves unrelated reviews even when deleting a directive moves them up a line", () => {
    using app = makeProject({ [client]: `${directive}\nvoid import(path);` });
    const project = defineProject({
      coding: { noLintDisable: true },
      conventions: {
        reviewDynamicImports: [{ file: client, kind: "import", reason: "Check the bundle." }],
      },
    });
    const probe = checkout(app.root, project);
    const fixed = probe({
      file: client,
      replace: [`${directive}\n`, ""],
      expect: { repair: { code: "lint_disable" } },
    });
    assert.equal(fixed.report.reviews[0]?.line, 1);
    assert.equal(fixed.baseline.entries.length, 0);
  });

  await it("distinguishes source checks and local boundaries by their diagnostic and rule", () => {
    using app = makeProject({
      [client]: "",
      "src/shop/contract.ts": "",
      "src/catalog/load.ts": "",
      "src/catalog/db.test.ts": "",
      "src/composition/start.ts": "",
      "src/catalog/contract.ts": 'import "../shop/contract.js";',
    });
    const project = defineProject({
      coding: { maxParameters: 2, explicitMembers: ["marker"] },
      rules: [
        defineRules("forbid-global", {
          "shop/no-log": { names: ["console.warn"], message: "Use the logger." },
        }),
      ],
    });
    const probe = checkout(app.root, project);

    for (const [append, diagnostic] of [
      ["function save(a, b, c) {}", { code: "max_parameters" }],
      ["console.warn(123);", { code: "restricted_global", ruleId: "shop/no-log" }],
      ["const group = { [marker]: 1, InvalidKey: 123 };", { code: "explicit_members" }],
    ] as const) {
      probe({ file: client, append, expect: { reject: diagnostic } });
    }

    for (const [path, code] of [
      ["catalog/load", "private_import"],
      ["catalog/db.test", "test_import"],
      ["composition/start", "composition_import"],
      ["catalog/contract", "owner_cycle"],
    ] as const) {
      probe({
        file: client,
        append: `import "../${path}.js";`,
        expect: { reject: { code, target: `src/${path}.ts`, phase: "runtime" } },
      });
    }
  });

  await it("uses the installed workspace export and rejects a direct path into the same package", () => {
    const file = "apps/editor/src/font/use.ts";
    using app = makeProject({ ...makeWorkspace(), [file]: "" });
    mkdirSync(join(app.root, "node_modules/@studio"), { recursive: true });
    symlinkSync(
      join(app.root, "packages/labels"),
      join(app.root, "node_modules/@studio/labels"),
      "junction",
    );
    const probe = checkout(app.root, defineProject({}));
    const allowed = probe({
      file,
      append: 'import "@studio/labels";',
      expect: { allow: { target: "packages/labels/src/labels/api.ts", phase: "runtime" } },
    });
    assert.equal(allowed.report.dependencies[0]?.resolution, "package_export");
    probe({
      file,
      append: 'import "../../../../packages/labels/src/labels/local.js";',
      expect: {
        reject: {
          code: "package_boundary",
          target: "packages/labels/src/labels/local.ts",
          phase: "runtime",
        },
      },
    });
  });

  await it("counts duplicate and changed comments, and ignores old debt and strings", () => {
    using app = makeProject({ ...files, [client]: directive });
    const probe = checkout(app.root, defineProject({ coding: { noLintDisable: true } }));
    const duplicate = { file: client, append: directive, expect: lint };
    assert.equal(probe(duplicate).baseline.entries.length, 2);
    assert.equal(
      probe({ file: client, replace: [directive, "// oxlint-disable"], expect: lint }).baseline
        .entries.length,
      1,
    );
    probe({ file: client, replace: [directive, ""], expect: { repair: { code: "lint_disable" } } });
    assert.throws(
      () => probe({ ...duplicate, append: `const text = "${directive}";` }),
      /Added none/,
    );
    assert.throws(
      () => checkout(app.root, defineProject({}))(duplicate),
      /lint_disable.*Added none/,
    );
    assert.throws(() => probe({ ...duplicate, append: "const =" }), /TS\d+/);
  });

  await it("rejects missing and ambiguous edits, tests, and files outside the declared inventory", () => {
    const test = "src/shop/view.test.ts";
    using app = makeProject({ ...files, [client]: "// aaa", [test]: "" });
    const probe = checkout(app.root, defineProject({ files: [client, server, test] }));
    for (const file of [shared, test, "src/missing.ts"]) {
      assert.throws(() => probe({ ...banned, file }), /inventory/);
    }
    for (const replace of [
      ["aa", "b"],
      ["missing", "b"],
      ["aaa", "aaa"],
    ] as const) {
      assert.throws(() => probe({ file: client, replace, expect: lint }), /unique replacement/);
    }
    assert.equal(
      sourceEdit({ file: client, replace: ["aaa", "$&"], expect: lint }).apply("// aaa"),
      "// $&",
    );
  });

  await it("rejects an empty app list, malformed expectations and unknown fields before running", () => {
    const project = defineProject({});
    const name = "checkout";
    assert.throws(() => testAdoption(project, { name, cases: [] }), /at least one adoption case/);
    assert.throws(
      () => testAdoption({ ...project }, { name, cases: [banned] }),
      /original project/,
    );
    for (const change of [
      { ...banned, file: "../app.ts" },
      { ...banned, file: "/app.ts" },
      { ...banned, append: " " },
      { ...banned, replace: ["a", "b"] },
      { ...banned, expect: { allow: true } },
      { ...banned, expect: { reject: { ...reject, ruleId: "" } } },
      { ...banned, expect: { reject: { code: "restricted_import" } } },
      { ...banned, expect: { reject, allow: runtimeEdge } },
      { ...banned, expect: { repair: { code: "lint_disable" } } },
    ]) {
      // @ts-expect-error Malformed adoption cases must also fail at runtime.
      assert.throws(() => testAdoption(project, { name, cases: [change] }), /cases/);
    }
  });
});
