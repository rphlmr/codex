import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeProject } from "../../test/project/fixture.ts";
import { defineProject } from "./project.public.ts";
import { defineRules } from "./rules.public.ts";

await describe("policy callback inputs", async () => {
  await it("should not let a project factory change the checkout or change the scan options", () => {
    using app = makeProject({
      "src/orders/use.ts": 'import "../catalog/store.ts";',
      "src/catalog/store.ts": "export {};",
    });
    using other = makeProject({ "src/other.ts": "" });
    const project = defineProject((context) => {
      Reflect.set(context, "root", other.root);
      Reflect.set(context, "files", ["src/other.ts"]);
      Reflect.set(context, "scope", ["src/other.ts"]);
      return {};
    });
    const expected = defineProject({}).inspect({ root: app.root });

    assert.equal(expected.issues[0]?.code, "private_import");
    assert.deepEqual(project.inspect({ root: app.root }), expected);
    assert.deepEqual(project.discover({ root: app.root }).report, expected);
    const invalid = defineProject((context) => {
      Object.assign(context, { root: other.root });

      return {};
    });
    assert.throws(() => invalid.inspect({ root: app.root }), /read only.*root/);
    assert.throws(() => invalid.discover({ root: app.root }), /read only.*root/);
  });

  await it("should stop a predicate that changes ownership before another import is checked", () => {
    using app = makeProject({
      "src/orders/use.ts": 'import "../catalog/api.public.ts";\nimport "../catalog/store.ts";',
      "src/catalog/api.public.ts": "export {};",
      "src/catalog/store.ts": "export {};",
    });
    const project = defineProject({
      rules: [
        defineRules({
          "orders/no-foreign-store": {
            kind: "forbid-import",
            from: (source) => {
              Object.assign(source, { owner: "src/catalog" });
              return false;
            },
            target: "store",
            message: "Ask for the catalog.",
          },
        }),
      ],
    });

    for (const scan of [project.inspect, project.discover]) {
      assert.throws(
        () => scan({ root: app.root }),
        /orders\/no-foreign-store.*failed in from.*owner/,
      );
    }
    const clean = defineProject({}).inspect({ root: app.root });
    assert.deepEqual(
      clean.issues.map(({ code, line }) => [code, line]),
      [["private_import", 2]],
    );
  });

  await it("should make nested selections and source and import facts immutable across callbacks", () => {
    using app = makeProject({
      "src/orders/use.ts": 'import { read } from "../catalog/store.ts";',
      "src/catalog/store.ts": "export const read = 1;",
    });
    const rules = defineRules({
      "orders/no-access": {
        kind: "forbid-import",
        target(context) {
          const { from, to, dependency } = context;
          assert.ok(to);
          assert.equal(Reflect.set(context, "to", null), false);
          assert.equal(Reflect.set(from, "owner", null), false);
          assert.equal(Reflect.set(to, "role", "entry"), false);
          assert.equal(Reflect.set(dependency, "target", "other.ts"), false);
          assert.equal(Reflect.set(dependency.selections, "length", 0), false);
          const first = dependency.selections[0];
          assert.ok(first);
          assert.equal(Reflect.set(first, "name", "write"), false);

          return false;
        },
        message: "Use a public method.",
      },
      "orders/register-read": {
        kind: "require-registration",
        registry: "src/orders/start.ts",
        target: (context) => {
          assert.equal(Reflect.set(context, "from", null), false);
          return false;
        },
        message: "Load the declarations.",
      },
    });
    const project = defineProject({ rules: [rules] });
    const before = defineProject({}).inspect({ root: app.root });
    assert.deepEqual(project.inspect({ root: app.root }), before);
    assert.deepEqual(project.discover({ root: app.root }).report, before);
  });
});
