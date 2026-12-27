import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Rules } from "./contract.ts";
import { codingPreset, makeProject } from "../../../test/project/fixture.ts";
import { inspectProject } from "../inspect.public.ts";

await describe("optional rules", async () => {
  await it("should run only the requested checks and leave the underlying graph alone", () => {
    using project = makeProject({
      "src/orders/BadPath.ts": "// eslint-disable-next-line\nfunction makeOrder(a, b, c) {}",
      "src/cart/item.ts": "const load = (a, b, c) => 1;",
      "src/cart/item.test.ts": "invalid source text",
    });

    const normal = project.scan();
    const checked = project.scan({ rules: codingPreset.rules, scope: ["src/orders"] });

    assert.deepEqual(normal.issues, []);
    assert.deepEqual(normal.reviews, []);
    assert.deepEqual(checked.sources, normal.sources);
    assert.deepEqual(checked.dependencies, normal.dependencies);
    assert.deepEqual(
      checked.issues.map(({ code, line }) => [code, line]),
      [
        ["lint_disable", 1],
        ["source_path", 1],
        ["max_parameters", 2],
      ],
    );
    assert.deepEqual(project.scan({ rules: { maxParameters: 3 } }).issues, []);
    assert.deepEqual(
      project.scan({ rules: { kebabCase: (source) => source.role === "entry" } }).issues,
      [],
    );
  });

  await it("should accept routing conventions while checking nested folders and file suffixes", () => {
    using project = makeProject({
      "src/routes/(shop)/[slug]/$id.tsx": "",
      "src/routes/_index.tsx": "",
      "src/routes/[...pages]/page.ts": "",
      "src/fine/price-view.public.ts": "",
      "src/notFine/cost.ts": "",
      "src/fine/priceView.ts": "",
    });

    assert.deepEqual(
      project.scan({ rules: codingPreset.rules }).issues.map((issue) => issue.file),
      ["src/fine/priceView.ts", "src/notFine/cost.ts"],
    );
  });

  await it("should reject invalid options before attempting to open a project", () => {
    for (const rules of [
      { maxParameters: -1 },
      { maxParameters: 1.5 },
      { explicitMembers: [""] },
      { imports: [{ target: "", message: "Invalid" }] },
      { globals: [{ names: [] }] },
      { globals: [{ names: [" fetch "] }] },
      { imports: [{ target: "foo", members: [" send"], message: "Invalid" }] },
      { registries: [{ target: "x", registry: "  " }] },
    ]) {
      assert.throws(() => inspectProject({ root: "/unavailable", rules }), /Invalid rules/);
    }
  });

  await it("should reject public entries in private folders even when no file imports them", () => {
    using project = makeProject({
      "src/labels/adapters/db.public.ts": "export const key = 1;",
      "src/labels/adapters/query.ts": "",
      "src/labels/contract.ts": "",
    });
    const rules = {
      privateEntries: [
        {
          from: (source) => source.file.includes("/adapters/"),
          message: "Wire adapters in composition.",
        },
      ],
    } satisfies Rules;

    const { issues } = project.scan({ rules });
    assert.deepEqual(
      issues.map(({ code, file, message }) => [code, file, message]),
      [["private_entry", "src/labels/adapters/db.public.ts", "Wire adapters in composition."]],
    );
  });
});

await describe("import restrictions", async () => {
  await it("should explain one edge once, keep the built-in evidence and preserve additive restrictions", () => {
    using project = makeProject({
      "src/cart/total.ts": 'import "../pricing/db.js"; import "../pricing/math.js";',
      "src/pricing/db.ts": "",
      "src/pricing/math.ts": "",
    });
    const rules = {
      imports: [
        {
          from: (source) => source.owner === "src/cart",
          target: "src/pricing/db.ts",
          message: "Inject storage.",
        },
        { target: "src/pricing/db.ts", message: "Less specific." },
      ],
    } satisfies Rules;
    const { issues } = project.scan({
      rules,
      scope: ["src/pricing"],
      restrict: ({ to }) => (to?.file.endsWith("/db.ts") ? "Use a read port." : null),
    });

    assert.deepEqual(
      issues.map(({ code }) => code),
      ["policy", "restricted_import", "private_import"],
    );
    const match = issues.find((issue) => issue.code === "restricted_import");

    assert.ok(match?.code === "restricted_import");
    assert.equal(match.message, "Inject storage. Found ../pricing/db.js");
    assert.equal(match.boundary?.code, "private_import");
    assert.equal(match.boundary?.target, "src/pricing/db.ts");
    assert.equal(issues[2]?.target, "src/pricing/math.ts");
  });

  await it("should reject reserved runtime members through aliases, forwarded names and opaque namespaces", () => {
    using project = makeProject({
      "src/view/start.ts": [
        'import { send as post } from "transport";',
        'import type { send } from "transport";',
        'import { type send as Type, read } from "transport";',
        'import * as safe from "transport"; safe.read();',
        'import * as api from "transport"; api["send"]();',
        'import * as escaped from "transport"; use(escaped);',
        'export { send as relay } from "transport";',
        'export * from "transport";',
        'const lazy = import("transport");',
        'const bridge = require("transport");',
      ].join("\n"),
    });
    const runtime = project.scan({
      rules: {
        imports: [
          { target: "transport", members: ["send"], phase: "runtime", message: "Use a port." },
        ],
      },
    });
    const erased = project.scan({
      rules: {
        imports: [
          { target: "transport", members: ["send"], phase: "type", message: "Share a contract." },
        ],
      },
    });

    assert.deepEqual(
      runtime.issues.map(({ line }) => line),
      [1, 5, 6, 7, 8, 9, 10],
    );
    assert.deepEqual(
      erased.issues.map(({ line }) => line),
      [2, 3],
    );
  });

  await it("should apply project restrictions to approved wiring, external modules and missing files", () => {
    using project = makeProject({
      "src/composition/start.ts":
        'import "../search/client.js";\nimport "platform";\nimport "./missing.js";',
      "src/search/client.ts": "",
    });
    const { issues } = project.scan({
      allowWiring: () => true,
      rules: {
        imports: [
          {
            from: (source) => source.composition !== null,
            target: ({ to, dependency }) => to?.owner === "src/search" || !dependency.target,
            message: ({ from }) => `Check ${from.file}.`,
          },
        ],
      },
    });

    assert.deepEqual(
      issues.map(({ code }) => code),
      Array(3).fill("restricted_import"),
    );
    assert.match(issues[0]?.message ?? "", /Check src\/composition\/start.ts/);
    const missing = issues[2];

    assert.ok(missing?.code === "restricted_import");
    assert.equal(missing.boundary?.code, "unresolved_import");
  });
});

await describe("registration", async () => {
  const registry = "src/composition/catalog.ts";
  const entry = "src/notes/plugin.public.ts";
  const rules = {
    registries: [{ registry, target: "extensions", members: ["define"] }],
  } satisfies Rules;

  await it("should require one runtime registration per declaring file in either selected direction", () => {
    using project = makeProject({
      [registry]: 'import type { Note } from "../notes/plugin.public.js";',
      [entry]:
        'import { define as install } from "extensions";\nimport { define as add } from "extensions";',
      "src/editor/panel.ts": 'import { type define } from "extensions";',
      "src/notes/style.ts": 'import { style } from "extensions";',
    });

    for (const scope of [[], [registry], [entry]]) {
      const { issues } = project.scan({ rules, scope });

      assert.deepEqual(
        issues.map(({ code, file, target, line }) => [code, file, target, line]),
        [["missing_registration", entry, registry, 1]],
      );
    }

    assert.deepEqual(project.scan({ rules, scope: ["src/editor"] }).issues, []);
    project.write(registry, 'import "../notes/plugin.public.js";');
    assert.deepEqual(project.scan({ rules }).issues, []);
  });

  await it("should report a missing registry and respect the declaring file filter", () => {
    using project = makeProject({ [entry]: 'import * as api from "extensions"; api.define({});' });
    const { issues } = project.scan({ rules });

    assert.equal(issues[0]?.code, "missing_registration");
    assert.deepEqual(
      project.scan({
        rules: {
          registries: [{ registry, target: "extensions", from: (s) => s.role === "internal" }],
        },
      }).issues,
      [],
    );
  });
});
