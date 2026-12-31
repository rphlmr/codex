import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeChecker } from "../../test/consumer/fixture.ts";
import { defineProject } from "./project.public.ts";
import { defineRules } from "./rules.public.ts";
import { files } from "./selectors.public.ts";
import { testLayout, testProject, testRule } from "./testing.public.ts";

const orders = defineRules({
  "orders/no-storage": {
    kind: "forbid-import",
    from: files({ under: "src/orders" }),
    target: "src/storage/database.ts",
    message: "Ask for storage.",
  },
});
const policy = defineProject({ rules: [orders] });

const edge = {
  file: "src/orders/read.ts",
  specifier: "catalog/service",
  target: "src/catalog/service.ts",
  phase: "runtime",
  resolution: "source",
} as const;

testLayout(policy, {
  name: "check every resolution of a local alias with real files and a tsconfig",
  files: {
    "tsconfig.json": JSON.stringify({
      compilerOptions: { paths: { "catalog/*": ["./src/catalog/*"] } },
    }),
    [edge.file]:
      'import "catalog/service"; import "sdk"; import type { T } from "catalog/service"; import "catalog/service";',
  },
  expect: {
    [edge.file]: { owner: "src/orders" },
    [edge.target]: { owner: "src/catalog" },
  },
  imports: [edge, edge, { ...edge, phase: "type" }],
});

testRule(orders, {
  id: "orders/no-storage",
  project: policy,
  scope: ["src/storage"],
  valid: [{ "src/storage/database.ts": "", "src/orders/read.ts": "" }],
  invalid: [
    {
      files: {
        "src/storage/database.ts": "",
        "src/orders/read.ts": 'import "../storage/database.js";',
      },
      at: [{ file: "src/orders/read.ts", line: 1, boundary: "private_import" }],
    },
  ],
});

testProject(
  defineProject(({ root }) => {
    const operation = defineRules({
      "orders/no-disk": {
        kind: "forbid-import",
        target: "node:fs",
        message: `Inject a storage service from ${root}.`,
      },
    });

    return { rules: [operation] };
  }),
  {
    name: "project factories can own dynamic rule groups",
    valid: [{ "src/orders/read.ts": 'import "node:path";' }],
    invalid: [
      {
        files: { "src/orders/read.ts": 'import "node:fs";' },
        at: [
          {
            file: "src/orders/read.ts",
            line: 1,
            code: "restricted_import",
            ruleId: "orders/no-disk",
          },
        ],
      },
    ],
  },
);

await describe("the copied test helper", async () => {
  await it("should reject misspelled project bindings and invalid examples before test registration", () => {
    const file = "src/orders/read.ts";
    const cases = {
      id: "orders/no-storage",
      valid: [{ [file]: "" }],
      invalid: [{ files: { [file]: 'import "../storage/database.js";' }, at: [{ file, line: 1 }] }],
    } as const;

    // @ts-expect-error Reject a misspelled project key.
    assert.throws(() => testRule(orders, { ...cases, projet: policy }), /projet/);
    // @ts-expect-error A project cannot be null.
    assert.throws(() => testRule(orders, { ...cases, project: null }), /original project/);
    // @ts-expect-error A plain object is not a project.
    assert.throws(() => testRule(orders, { ...cases, project: {} }), /original project/);
    // @ts-expect-error Valid examples cannot be empty.
    assert.throws(() => testRule(orders, { ...cases, project: policy, valid: [] }), /valid/);
    assert.throws(
      () =>
        testRule(orders, {
          ...cases,
          // @ts-expect-error Reject misspelled expectations.
          invalid: [{ files: {}, at: [{ file, line: 1, boundry: "private_import" }] }],
        }),
      /boundry/,
    );
    const projectCases = {
      name: "test a project",
      valid: cases.valid,
      invalid: [{ files: {}, at: [{ file, line: 1, code: "private_import" }] }],
    };
    // @ts-expect-error Reject a misspelled scope key.
    assert.throws(() => testProject(policy, { ...projectCases, scpoe: [file] }), /scpoe/);
    assert.throws(
      () =>
        testProject(policy, {
          ...projectCases,
          // @ts-expect-error Review codes must be known diagnostics.
          review: [{ files: {}, at: [{ file, line: 0, code: "typo" }] }],
        }),
      /review.*at/,
    );
  });

  await it("should fail on external, absent, duplicated or type-only imports when a runtime source was expected", () => {
    using app = makeChecker();
    const test = "tools/architecture/resolution.test.ts";
    for (const [source, mapped, reason] of [
      ['import "catalog/service";', false, /runtime\/external/],
      ["", true, /got \[\]/],
      [
        'import "catalog/service"; import "catalog/service";',
        true,
        /got .*runtime\/source.*runtime\/source/,
      ],
      ['import type { T } from "catalog/service";', true, /type\/source/],
    ] as const) {
      const fixture = {
        name: "resolve the alias",
        files: {
          [edge.file]: source,
          "tsconfig.json": JSON.stringify({
            compilerOptions: mapped
              ? { paths: { "catalog/*": ["./src/catalog/*"] } }
              : { baseUrl: "src" },
          }),
        },
        expect: { [edge.file]: { owner: "src/orders" }, [edge.target]: { owner: "src/catalog" } },
        imports: [edge],
      };
      app.write(
        test,
        [
          'import { testLayout } from "./definitions/testing.public.ts";',
          'import project from "./project.ts";',
          `testLayout(project, ${JSON.stringify(fixture)});`,
        ].join("\n"),
      );
      const result = app.run({ args: ["--test", test], exit: 1 });
      assert.match(
        result.stdout + result.stderr,
        /Unexpected import .*catalog\/service.*--trace-imports/,
      );
      assert.match(result.stdout + result.stderr, reason);
    }
  });

  await it("fails if a clean example produces a review or an expected review disappears", () => {
    using app = makeChecker();
    const test = "tools/architecture/policy.test.ts";
    app.write(
      test,
      [
        'import { defineProject } from "./definitions/project.public.ts";',
        'import { testProject } from "./definitions/testing.public.ts";',
        'const file = "src/load.ts";',
        'const project = defineProject({ conventions: { reviewDynamicImports: [{ file, kind: "import", reason: "Check the runtime." }] } });',
        'testProject(project, { name: "require the right outcome",',
        '  valid: [{ [file]: "import(theme);" }],',
        '  review: [{ files: { [file]: "" }, at: [{ file, line: 1, code: "dynamic_import" }] }],',
        '  invalid: [{ files: { [file]: "require(theme);" }, at: [{ file, line: 1, code: "dynamic_import" }] }],',
        "});",
      ].join("\n"),
    );
    const result = app.run({ args: ["--test", "--test-reporter=tap", test], exit: 1 });
    assert.match(result.stdout, /# fail 2\b/);
    assert.match(result.stdout, /# pass 1\b/);
  });

  await it("fails on a missing or misclassified source even when the fixture has no imports", () => {
    using app = makeChecker();
    const test = "tools/architecture/rules/layout.test.ts";
    const file = "src/orders/read.ts";
    for (const [expected, reason] of [
      ['"src/orders/read.ts": {owner:null}', /Unexpected owner for src\/orders\/read.ts/],
      ['"src/orders/read.ts": {owner:"src/orders",role:"entry"}', /Unexpected role/],
      ['"build/test.ts": {owner:null}', /Missing build\/test.ts/],
    ] as const) {
      app.write(
        test,
        [
          'import { testLayout } from "../definitions/testing.public.ts";',
          'import project from "../project.ts";',
          `testLayout(project, { name: "classify", files: {"${file}":""}, expect: {${expected}} });`,
        ].join("\n"),
      );
      const result = app.run({ args: ["--test", test], exit: 1 });
      assert.match(result.stdout + result.stderr, reason);
    }

    assert.throws(() => testLayout(policy, { name: "empty", expect: {} }), /at least one/);
    assert.throws(
      // @ts-expect-error Reject a misspelled owner key.
      () => testLayout(policy, { name: "typo", expect: { [file]: { owner: null, ownr: "src" } } }),
      /ownr/,
    );
  });

  await it("fails when an id is shadowed, inactive, bound to another definition or masking a missing file", () => {
    using app = makeChecker();
    const test = "tools/architecture/rules/local.test.ts";
    const source = [
      'import { defineRules } from "../definitions/rules.public.ts";',
      'import { defineProject } from "../definitions/project.public.ts";',
      'import { testRule } from "../definitions/testing.public.ts";',
      'const rule = { kind:"forbid-import", target:"./db.ts", message:"Inject storage." };',
      'const group = defineRules({ "cart/no-db": rule });',
    ];

    for (const [groups, target, reason] of [
      ['[{ "cart/shadow": rule }, group]', '"src/db.ts": "",', /cart\/shadow/],
      ["[]", '"src/db.ts": "",', /not registered/],
      ['[{ "cart/no-db": { ...rule } }]', '"src/db.ts": "",', /not registered/],
      ["[group]", "", /unresolved_import/],
    ] as const) {
      app.write(
        test,
        [
          ...source,
          `const project = defineProject({ rules: ${groups} });`,
          "testRule(group, {",
          '  id: "cart/no-db", project,',
          '  valid: [{ "src/read.ts": "" }],',
          `  invalid: [{ files: { ${target} "src/read.ts": 'import "./db.ts";' }, at: [{ file: "src/read.ts", line: 1 }] }],`,
          "});",
        ].join("\n"),
      );

      const result = app.run({ args: ["--test", test], exit: 1 });

      assert.match(result.stdout + result.stderr, reason);
    }
  });
});
