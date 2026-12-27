import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeProject } from "../../test/project/fixture.ts";
import { defineProject } from "./project.public.ts";
import { defineRules } from "./rules.public.ts";
import { files, moduleRef } from "./selectors.public.ts";

await describe("named decisions", async () => {
  await it("keeps the first id, original member, phase and underlying boundary on incoming edges", () => {
    using app = makeProject({
      "src/orders/use.ts": [
        'import { read as load } from "../catalog/store.js";',
        'import { type read, format } from "../catalog/store.js";',
      ].join("\n"),
      "src/catalog/store.ts": "export const read = 1, format = 2;",
    });
    const orders = defineRules({
      "orders/no-storage": {
        kind: "forbid-import",
        from: files({ under: "src/orders" }),
        target: moduleRef("src/catalog/store.ts", "@shop/storage"),
        phase: "runtime",
        members: ["read"],
        message: "Ask for a catalog.",
      },
    });
    const general = defineRules({
      "store/no-read": {
        kind: "forbid-import",
        target: "src/catalog/store.ts",
        members: ["read"],
        phase: "runtime",
        message: "Use a public operation.",
      },
    });
    const options = { root: app.root, scope: ["src/catalog/store.ts"] };
    const report = defineProject({ rules: [orders, general] }).inspect(options);
    const [first, second] = report.issues;

    assert.equal(report.issues.length, 2);
    assert.equal(first?.code, "restricted_import");
    assert.equal(first.ruleId, "orders/no-storage");
    assert.equal(first.file, "src/orders/use.ts");
    assert.equal(first.line, 1);
    assert.equal(first.target, "src/catalog/store.ts");
    assert.equal(first.boundary?.code, "private_import");
    assert.match(first.message, /^Ask for a catalog/);
    assert.equal(second?.code, "private_import");
    assert.equal(second.line, 2);

    const reversed = defineProject({ rules: [general, orders] }).inspect(options);
    const [matched] = reversed.issues;

    assert.equal(matched?.code, "restricted_import");
    assert.equal(matched.ruleId, "store/no-read");
    assert.deepEqual(matched.boundary, first.boundary);
  });

  await it("calls a factory once per scan with the selected root, before narrowing the report", () => {
    using one = makeProject({
      "app/features/a/list.ts": "fetch('/')",
      "app/features/b/list.ts": "",
    });
    using two = makeProject({ "app/features/c/list.ts": "fetch('/')" });
    const visited: string[] = [];
    const project = defineProject(({ root }) => {
      visited.push(root);

      return {
        layout: { extend: { featuresIn: ["app/features"] } },
        rules: [
          defineRules({
            "domain/no-fetch": {
              kind: "forbid-global",
              names: ["fetch"],
              message: (name) => `Inject ${name}.`,
            },
          }),
        ],
      };
    });

    const checked = project.inspect({ root: one.root, scope: ["app/features/a"] });
    const next = project.inspect({ root: two.root });

    assert.equal(checked.sources.length, 2);
    assert.equal(checked.selected.length, 1);
    assert.equal(checked.issues[0]?.message, "Inject fetch.");
    assert.equal(next.sources[0]?.owner, "app/features/c");
    assert.deepEqual(visited, [one.root, two.root]);
    assert.throws(() => project.inspect({ root: one.root, signal: AbortSignal.abort() }), /abort/i);
    assert.deepEqual(visited, [one.root, two.root]);
  });

  await it("rejects duplicate ids across topics and names malformed decisions before scanning", () => {
    const group = defineRules({
      "cart/no-fs": { kind: "forbid-import", target: "node:fs", message: "Use storage." },
    });
    const conflict = defineRules({
      "cart/no-fs": { kind: "forbid-global", names: ["fetch"], message: "Use storage." },
    });
    const badRegistry = defineRules({
      "cart/register": {
        kind: "require-registration",
        registry: "src/composition",
        target: "extensions",
        message: "Load the operation at startup.",
      },
    });
    const options = { root: "/unavailable" };

    assert.throws(
      () => defineProject({ rules: [group, conflict] }).inspect(options),
      /Duplicate rule "cart\/no-fs"/,
    );
    assert.throws(
      () => defineProject({ rules: [badRegistry] }).inspect(options),
      /cart\/register.*registry/,
    );
  });

  await it("rejects misspelled fields from widened values, including an attempt to replace the rule id", () => {
    const wrong = {
      kind: "forbid-import",
      target: "kit",
      member: ["read"],
      message: "Use storage.",
    } as const;
    const forged = {
      kind: "forbid-import",
      target: "kit",
      ruleId: "other",
      message: "Use storage.",
    } as const;
    const options = { root: "/unavailable" };

    assert.throws(
      () => defineProject({ rules: [defineRules({ "cart/wrong": wrong })] }).inspect(options),
      /cart\/wrong.*member.*Unknown/,
    );
    assert.throws(
      () => defineProject({ rules: [defineRules({ "cart/wrong": forged })] }).inspect(options),
      /cart\/wrong.*ruleId/,
    );
  });

  await it("can require kebab-case even where a router would accept special names", () => {
    using app = makeProject({
      "src/[slug]/view.ts": "",
      "src/scripts/_index.ts": "",
      "src/scripts/load-page.public.ts": "",
    });
    const root = app.root;
    const routing = defineProject({ coding: { kebabCasePaths: true } });
    const strict = defineProject({ coding: { kebabCasePaths: "strict" } });

    assert.deepEqual(routing.inspect({ root }).issues, []);
    assert.deepEqual(
      strict.inspect({ root }).issues.map(({ code, file }) => [code, file]),
      [
        ["source_path", "src/[slug]/view.ts"],
        ["source_path", "src/scripts/_index.ts"],
      ],
    );
    assert.deepEqual(
      strict.inspect({ root, scope: ["src/scripts"] }).issues.map(({ file }) => file),
      ["src/scripts/_index.ts"],
    );
    assert.throws(
      // @ts-expect-error Unknown naming modes must also fail at runtime.
      () => defineProject({ coding: { kebabCasePaths: "strcit" } }).inspect({ root }),
      /kebabCase/,
    );
  });

  await it("checks coding and registration on the selected registry without losing the source", () => {
    using app = makeProject({
      "src/cart/create.public.ts": 'import { define } from "extensions";',
      "src/tools/BadRegistry.ts": 'import type { create } from "../cart/create.public.js";',
    });
    const project = defineProject({
      coding: { kebabCasePaths: true },
      rules: [
        defineRules({
          "cart/register": {
            kind: "require-registration",
            target: "extensions",
            members: ["define"],
            registry: "src/tools/BadRegistry.ts",
            message: "Load the cart.",
          },
        }),
      ],
    });

    const { issues } = project.inspect({ root: app.root, scope: ["src/tools"] });

    assert.deepEqual(
      issues.map(({ code }) => code),
      ["missing_registration", "source_path"],
    );
    assert.equal(issues[0]?.code, "missing_registration");
    assert.equal(issues[0].ruleId, "cart/register");
    assert.equal(issues[0].target, "src/tools/BadRegistry.ts");
    assert.ok(issues[1] && !("ruleId" in issues[1]));
  });
});
