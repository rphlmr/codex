import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Architecture } from "./contract.ts";
import { codingPreset, makeProject } from "../../../test/project/fixture.ts";
import { resolveOptions } from "./resolve.public.ts";

await describe("project policy", async () => {
  await it("should preserve the flat API, shared objects and the coding preset across scans", () => {
    using project = makeProject({
      "src/items/BadName.ts": "// eslint-disable-next-line\nexport function save(id, date, tag) {}",
    });
    const base = Object.freeze({ extends: [codingPreset] } satisfies Architecture);
    const local = {
      extends: [base],
      rules: { maxParameters: 3, kebabCase: false },
    } satisfies Architecture;
    const original = project.scan({ rules: codingPreset.rules });

    assert.deepEqual(project.scan(base), original);
    assert.deepEqual(
      project.scan(local).issues.map((issue) => issue.code),
      ["lint_disable"],
    );
    assert.deepEqual(project.scan(base), original);
    assert.deepEqual(
      original.issues.map((issue) => issue.code),
      ["lint_disable", "source_path", "max_parameters"],
    );
  });

  await it("should apply a shared ancestor only once and keep each independent restriction", () => {
    using project = makeProject({
      "src/orders/list.ts": 'import "session";',
      "src/orders/save.ts": "export function save(id, name) {}",
    });
    const base = {
      rules: { maxParameters: 2 },
      restrict: () => "Base policy.",
    } satisfies Architecture;
    const left = { extends: [base], rules: { maxParameters: 1 } } satisfies Architecture;
    const right = { extends: [base], restrict: () => "Other policy." } satisfies Architecture;

    const report = project.scan({ extends: [left, right] });

    assert.deepEqual(
      report.issues.map((issue) => issue.code),
      ["policy", "policy", "max_parameters"],
    );
    assert.deepEqual(
      report.issues.slice(0, 2).map((issue) => issue.message),
      ["Base policy.", "Other policy."],
    );
  });

  await it("should replace layout choices and wiring permissions without combining grants", () => {
    using project = makeProject({
      "app/areas/cart/use.ts": 'import "../orders/service.js";',
      "app/areas/orders/service.ts": "",
      "app/areas/orders/list.ts": "",
      "app/start/open.ts":
        'import "../areas/orders/service.js";\nimport "../areas/orders/list.js";',
    });
    const base = {
      featuresIn: ["old/areas"],
      wireServicesIn: ["app/start"],
      allowWiring: ({ to }) => to?.file === "app/areas/orders/service.ts",
    } satisfies Architecture;
    const later = { featuresIn: ["app/areas"] } satisfies Architecture;

    const report = project.scan({
      extends: [base, later],
      allowWiring: ({ to }) => to?.file === "app/areas/orders/list.ts",
    });

    assert.deepEqual(
      report.issues.map((issue) => [issue.file, issue.target]),
      [
        ["app/areas/cart/use.ts", "app/areas/orders/service.ts"],
        ["app/start/open.ts", "app/areas/orders/service.ts"],
      ],
    );
  });

  await it("inherits each module convention separately and replaces a permission list as a unit", () => {
    const entry = "src/catalog/read.public.ts";
    const from = "src/catalog/store.ts";
    using project = makeProject({
      [from]: "export const list = 1; export type Row = number;",
      [entry]: [
        'export { list } from "./store.js";',
        'export type Item = import("./store.js").Row;',
        "import(theme);",
      ].join("\n"),
    });
    const base = {
      publicTypeAliases: "forbid",
      extends: [
        {
          conventions: {
            allowReexports: [{ entry, from, members: ["list"] }],
            reviewDynamicImports: [{ file: entry, kind: "import", reason: "Verify the theme." }],
          },
        },
      ],
    } satisfies Architecture;
    const original = project.scan(base);
    assert.deepEqual(
      original.issues.map(({ code }) => code),
      ["public_type_alias"],
    );
    assert.equal(original.reviews[0]?.code, "dynamic_import");
    const local = project.scan({
      extends: [base],
      conventions: { allowReexports: [], reviewDynamicImports: [] },
    });
    assert.deepEqual(
      local.issues.map(({ code }) => code),
      ["public_forward", "public_type_alias", "dynamic_import"],
    );
    assert.deepEqual(local.reviews, []);
    assert.deepEqual(project.scan(base), original);
    assert.throws(
      () => resolveOptions({ extends: [{ conventions: { allowReexports: "all" } }, base] }),
      /allowReexports/,
    );
  });

  await it("should report a cycle in extends before opening the project", () => {
    const parents: Architecture[] = [];
    const preset = { extends: parents } satisfies Architecture;
    parents.push({ extends: [preset] });

    assert.throws(
      () => resolveOptions({ root: "/unavailable", extends: [preset] }),
      /Circular config.*extends\[0\]/,
    );
  });

  await it("should reject misspelled keys, invalid paths and run options in any preset, even when shadowed", () => {
    for (const [invalid, detail] of [
      [{ root: "." }, "root"],
      [{ files: ["src/item.ts"] }, "files"],
      [{ scope: [] }, "scope"],
      [{ signal: new AbortController().signal }, "signal"],
      [{ rootWorkspace: "auto" }, "rootWorkspace"],
      [{ wireServicesIn: ["../outside"] }, "wireServicesIn"],
      [{ featuresIn: ["src/*"] }, "featuresIn"],
      [{ featuresIn: ["C:\\\\src"] }, "featuresIn"],
      [{ rules: { maxParameter: 3 } }, "maxParameter"],
      [{ rules: { maxParameters: -1 } }, "maxParameters"],
      [{ rules: { registries: [{ registry: "src/plugins/*.ts", target: "x" }] } }, "registry"],
      [{ overrides: [{ files: ["src/**"], rules: { registries: [] } }] }, "registries"],
      [{ overrides: [{ files: [], rules: {} }] }, "files"],
      [{ overrides: [{ files: ["!**/*.js"], rules: {} }] }, "files"],
      [{ overrides: [{ files: ["/src/**"], rules: {} }] }, "files"],
      [{ overrides: [{ files: ["src/**"], excludeFiles: ["../**"], rules: {} }] }, "excludeFiles"],
      [{ rules: { imports: [{ target: async () => false, message: "Invalid." }] } }, "target"],
    ] as const) {
      assert.throws(
        () =>
          resolveOptions({
            extends: [{ extends: [invalid] }, codingPreset],
            rules: codingPreset.rules,
          }),
        (error) => {
          assert.ok(error instanceof Error);
          assert.match(error.message, /config\.extends\[0\]\.extends\[0\]/);
          assert.ok(error.message.includes(detail), error.message);

          return true;
        },
      );
    }
  });

  await it("should reject non-object policies instead of silently checking with defaults", () => {
    for (const value of [
      null,
      new Date(),
      new Map(),
      new Set(),
      Promise.resolve({}),
      [],
      "./base.ts",
    ]) {
      assert.throws(() => resolveOptions(value), /plain configuration object/);
      assert.throws(() => resolveOptions({ extends: [value] }), /plain configuration object/);
      assert.throws(() => resolveOptions({ rules: value }), /plain configuration object/);
      assert.throws(
        () => resolveOptions({ overrides: [{ files: ["**"], rules: value }] }),
        /plain configuration object/,
      );
    }
  });

  await it("should report invalid fields without reevaluating getters or accepting promised paths", () => {
    let reads = 0;
    const rules = {
      get maxParameters() {
        reads++;

        return -1;
      },
    };

    assert.throws(() => resolveOptions({ rules }), /config\.rules\.maxParameters/);
    assert.equal(reads, 1);
    assert.throws(
      () => resolveOptions({ scope: [Promise.reject(new Error("Async failed"))] }),
      /scope/,
    );
  });

  await it("should reject incorrect callback results before they can be used as decisions", () => {
    const input = {
      isPublicFile: () => Promise.resolve(false),
      owner: () => 1,
      allowWiring: () => "yes",
      restrict: () => ({ message: "Invalid" }),
    };
    const { policy } = resolveOptions(input);
    using project = makeProject({ "src/a/list.ts": 'import "external";' });
    const report = project.scan();
    const [from] = report.sources;
    const [dependency] = report.dependencies;
    assert.ok(from && dependency);
    const context = { from, to: null, dependency };

    assert.throws(
      () => policy.isPublicFile?.(from.file),
      /Invalid return value for callback 'isPublicFile'/,
    );
    assert.throws(
      () => policy.owner?.(from.file, null),
      /Invalid return value for callback 'owner'/,
    );
    assert.throws(
      () => policy.allowWiring?.(context),
      /Invalid return value for callback 'allowWiring'/,
    );
    assert.throws(
      () => policy.restrictions[0]?.(context),
      /Invalid return value for callback 'restrict'/,
    );
  });
});

await describe("file overrides", async () => {
  await it("should preserve a cycle through a file excluded from an override and outside the report scope", () => {
    using project = makeProject({
      "src/cart/contract.ts": 'import "../orders/contract.js";',
      "src/orders/contract.ts": 'import "../cart/contract.js"; fetch("/orders");',
    });
    const scope = ["src/cart"];
    const config = {
      overrides: [
        {
          files: ["**/*.ts"],
          excludeFiles: ["src/orders/**"],
          rules: { globals: [{ names: ["fetch"] }] },
        },
      ],
    } satisfies Architecture;

    const report = project.scan({ extends: [config], scope });

    assert.equal(report.issues[0]?.code, "file_cycle");
    assert.deepEqual(report, project.scan({ scope }));
    assert.deepEqual(project.scan(config), project.scan());
  });

  await it("should keep inherited globals, put local messages first and honor later matching overrides", () => {
    using project = makeProject({
      "src/cart/read.ts": 'fetch("/prices");\nsetTimeout(done, 10);',
    });
    const base = {
      rules: { globals: [{ names: ["fetch", "setTimeout"], message: "Base rule." }] },
      overrides: [
        {
          files: ["src/**"],
          rules: { globals: [{ names: ["fetch"], message: "Inherited override." }] },
        },
      ],
    } satisfies Architecture;

    const report = project.scan({
      extends: [base],
      rules: { globals: [] },
      overrides: [
        {
          files: ["src/cart/**"],
          rules: { globals: [{ names: ["fetch"], message: "Cart override." }] },
        },
      ],
    });

    assert.deepEqual(
      report.issues.map((issue) => issue.message),
      ["Cart override.", "Base rule."],
    );
  });

  await it("should collect globals and signatures using the same scoped rules that emit diagnostics", () => {
    using project = makeProject({
      "src/orders/workflow.public.ts":
        "const request = globalThis.fetch;\nexport function save(id) { return request(id); }",
      "src/orders/io.ts": "fetch('/api'); export function io(a, b, c) {}",
      "src/admin/workflow.public.ts": "fetch('/admin'); export function run(id) {}",
    });
    const base = {
      extends: [codingPreset],
      overrides: [
        {
          files: ["**/workflow.public.{ts,tsx}"],
          excludeFiles: ["src/admin/**"],
          rules: { globals: [{ names: ["fetch"] }], maxParameters: 1 },
        },
      ],
    } satisfies Architecture;
    const config = {
      extends: [base],
      overrides: [
        { files: ["src/orders/**"], rules: { maxParameters: false } },
        { files: ["src/orders/workflow.public.ts"], rules: { maxParameters: 0 } },
      ],
    } satisfies Architecture;

    const report = project.scan(config);

    assert.deepEqual(
      report.issues.map((item) => [item.file, item.line, item.code]),
      [
        ["src/orders/workflow.public.ts", 1, "restricted_global"],
        ["src/orders/workflow.public.ts", 2, "max_parameters"],
      ],
    );
    assert.deepEqual(project.scan({ ...config, scope: ["src/admin"] }).issues, []);
  });

  await it("should match incoming imports by their source, preserve the original boundary and keep inherited restrictions", () => {
    using project = makeProject({
      "src/cart/use.ts": 'import "../catalog/service.js";\nimport "../catalog/list.public.js";',
      "src/catalog/service.ts": "",
      "src/catalog/list.public.ts": "",
    });
    const base = {
      rules: {
        imports: [{ target: ({ to }) => to?.owner === "src/catalog", message: "Catalog rule." }],
      },
    } satisfies Architecture;
    const local = {
      extends: [base],
      rules: { imports: [] },
      overrides: [
        {
          files: ["src/cart/**"],
          rules: {
            imports: [{ target: "src/catalog/service.ts", message: "Inject the catalog." }],
          },
        },
      ],
    } satisfies Architecture;

    const report = project.scan({ ...local, scope: ["src/catalog"] });
    const [specific, inherited] = report.issues;

    assert.equal(report.issues.length, 2);
    assert.ok(specific?.code === "restricted_import");
    assert.equal(specific.file, "src/cart/use.ts");
    assert.match(specific.message, /^Inject the catalog/);
    assert.equal(specific.boundary?.code, "private_import");
    assert.match(inherited?.message ?? "", /^Catalog rule/);
  });

  await it("should keep every registry and marker across presets and report each registration only once", () => {
    using project = makeProject({
      "src/catalog/load.ts":
        'import { define } from "extensions";\nconst api = { [marker]: 1, ...other };',
      "src/composition/registry.ts": "",
    });
    const base = {
      rules: {
        registries: [
          { target: "extensions", members: ["define"], registry: "src/composition/registry.ts" },
        ],
        explicitMembers: ["marker"],
      },
    } satisfies Architecture;

    const report = project.scan({
      extends: [base, base],
      rules: { explicitMembers: ["otherMarker"], registries: [] },
    });

    assert.deepEqual(
      report.issues.map((issue) => issue.code),
      ["missing_registration", "explicit_members"],
    );
  });
});
await describe("startup permissions", async () => {
  await it("should require exact resolved pairs even in additional assembly directories", () => {
    using app = makeProject({
      "app/start/main.ts":
        'import "../areas/catalog/service.js";\nimport "../areas/catalog/cache.js";',
      "app/areas/catalog/service.ts": "",
      "app/areas/catalog/cache.ts": "",
      "src/composition/main.ts": 'import "../../app/areas/catalog/service.js";',
      "src/cart/add.ts": 'import "../../app/areas/catalog/service.js";',
    });
    const target = "app/areas/catalog/service.ts";
    const layout = { featuresIn: ["app/areas"], wireServicesIn: ["app/start"] };

    assert.equal(app.scan(layout).issues.length, 4);
    const report = app.scan({
      ...layout,
      allowWiring: [
        { from: "app/start/main.ts", to: target },
        { from: "src/composition/main.ts", to: target },
        { from: "src/cart/add.ts", to: target },
      ],
    });

    assert.deepEqual(
      report.issues.map(({ file, target: resolved }) => [file, resolved]),
      [
        ["app/start/main.ts", "app/areas/catalog/cache.ts"],
        ["src/cart/add.ts", "app/areas/catalog/service.ts"],
      ],
    );
    assert.equal(
      app.scan({
        ...layout,
        allowWiring: [{ from: "app/start/main.ts", to: target.replace(".ts", ".js") }],
      }).issues.length,
      4,
    );
  });

  await it("should require approval when startup code and a private service share the same owner", () => {
    using app = makeProject({
      "app/start/main.ts": [
        'import "../services/database.ts";',
        'import "../services/load.ts";',
        'import "./environment.ts";',
        'import "../contract.ts";',
      ].join("\n"),
      "app/start/environment.ts": "",
      "app/contract.ts": "",
      "app/services/database.ts": "",
      "app/services/load.ts": 'import "./database.ts";',
    });
    const from = "app/start/main.ts";
    const to = "app/services/database.ts";
    const policy = { wireServicesIn: ["app/start"], allowWiring: [] };

    const blocked = app.scan(policy);
    const approved = app.scan({ ...policy, allowWiring: [{ from, to }] });

    assert.ok(blocked.sources.every((source) => source.owner === "app"));
    assert.deepEqual(
      blocked.issues.map((issue) => [issue.file, issue.line, issue.code]),
      [
        [from, 1, "private_import"],
        [from, 2, "private_import"],
      ],
    );
    assert.deepEqual(approved.issues, [blocked.issues[1]]);
    assert.deepEqual(app.scan().issues, []);
  });

  await it("should never merge inherited grants with a replacement or bypass a test import", () => {
    using app = makeProject({
      "src/composition/main.ts": 'import "../orders/service.js";\nimport "../orders/fake.test.js";',
      "src/orders/service.ts": "",
      "src/orders/fake.test.ts": "",
    });
    const from = "src/composition/main.ts";
    const preset = {
      allowWiring: [
        { from, to: "src/orders/service.ts" },
        { from, to: "src/orders/fake.test.ts" },
      ],
    };

    assert.deepEqual(
      app.scan(preset).issues.map(({ code }) => code),
      ["test_import"],
    );
    assert.deepEqual(
      app.scan({ extends: [preset], allowWiring: [] }).issues.map(({ code }) => code),
      ["private_import", "test_import"],
    );
  });

  await it("should refuse malformed grants before reading the project", () => {
    const from = "src/composition/main.ts";
    const to = "src/catalog/service.ts";

    for (const pair of [
      null,
      { from },
      { to },
      { from, to, any: true },
      { from, to: "" },
      { from, to: "../service.ts" },
      { from, to: "src/*.ts" },
      { from, to: "src/**/service.ts" },
      { from, to: "/src/service.ts" },
      { from, to: "src/service" },
      { from: "src/start.d.ts", to },
      { from: "src/./start.ts", to },
      { from, to: "src//service.ts" },
      { from, to: "src\\service.ts" },
    ]) {
      assert.throws(() => resolveOptions({ allowWiring: [pair] }), /allowWiring/);
    }

    assert.throws(() => resolveOptions({ featuresIn: { only: ["/src"] } }), /featuresIn/);
    assert.throws(
      () => resolveOptions({ wireServicesIn: { only: ["app/start"], append: true } }),
      /wireServicesIn/,
    );
  });
});
