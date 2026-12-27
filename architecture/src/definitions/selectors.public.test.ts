import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeSource } from "../../test/definitions/fixture.ts";
import { makeProject } from "../../test/project/fixture.ts";
import { defineProject } from "./project.public.ts";
import { defineRules } from "./rules.public.ts";
import { anyFile, files, getTarget, matches, moduleRef, pathsUnder } from "./selectors.public.ts";

await describe("file selectors", async () => {
  await it("matches exact paths in multiple trees, with reusable role and file exceptions", () => {
    const allowed = pathsUnder("src/admin", ["open.public.ts", "tasks/view.public.tsx"]);
    const selected = files({
      under: ["src/admin", "src/shop"],
      role: "entry",
      except: [files({ only: allowed }), { under: ["src/shop/public", "src/admin/public"] }],
    });

    assert.deepEqual(allowed, ["src/admin/open.public.ts", "src/admin/tasks/view.public.tsx"]);

    for (const [file, expected] of [
      ["src/admin/open.public.ts", false],
      ["src/admin/tasks/view.public.tsx", false],
      ["src/admin/tasks/view.public.ts", true],
      ["src/shop/public/open.public.ts", false],
      ["src/shop/open.public.ts", true],
      ["src/admin-old/api.public.ts", false],
    ] as const) {
      const source = makeSource({ file, role: "entry" });

      assert.ok(anyFile(source));
      assert.equal(selected(source), expected, file);
      assert.ok(!selected({ ...source, role: "internal" }));
    }

    assert.throws(() => pathsUnder("src", ["../store.ts"]));
    assert.throws(() => pathsUnder("src", ["drafts"]));
    assert.throws(() => pathsUnder("src", []));
    assert.throws(() => files({ only: [] }));
    assert.throws(() => files({ under: [] }));
  });

  await it("should match literal names and suffixes identically as criteria and exceptions", () => {
    const selected = files({
      under: "app",
      endsWith: [".client.ts", ".client.tsx"],
      except: [{ basename: ["preview.client.ts", "story.client.tsx"] }],
    });
    const main = files({ basename: "entry.client.tsx" });
    const other = files({ except: [{ endsWith: [".client.ts", ".client.tsx"] }] });

    for (const [file, include, entry, outside] of [
      ["app/ui/entry.client.tsx", true, true, false],
      ["app/not-entry.client.tsx", true, false, false],
      ["app/ui/preview.client.ts", false, false, false],
      ["app/story.client.tsx", false, false, false],
      ["app/ui/editor.client.ts", true, false, false],
      ["app/ui/client.ts", false, false, true],
      ["app/entry.client.tsx/view.ts", false, false, true],
      ["app-old/ui/entry.client.tsx", false, true, false],
    ] as const) {
      const source = makeSource({ file, role: "internal" });
      assert.deepEqual(
        [selected(source), main(source), other(source)],
        [include, entry, outside],
        file,
      );
    }
    assert.throws(() => files({ basename: [] }), /basename/);
    assert.throws(() => files({ endsWith: "" }), /endsWith/);
    assert.throws(() => files({ endsWith: ["folder/a.ts"] }), /endsWith/);
    assert.throws(() => files({ basename: "*.ts" }), /basename/);
  });

  await it("keeps matcher results stable between scans", () => {
    const check = matches(/^store(?:[A-Z]|$)/);

    assert.ok(check("storeClient"));
    assert.ok(check("storeClient"));
    assert.ok(!check("storefront"));
    assert.throws(() => matches(/ops/g), /stateful/);
    assert.throws(() => matches(/ops/y), /stateful/);
  });

  await it("matches complete directories, segments and exceptions without widening a filename", () => {
    using app = makeProject({
      "src/orders/io/operations.public.ts": "",
      "src/orders/io/other-operations.public.ts": "",
      "src/orders/io/sender.ts": "",
      "src/orders/io/sender.tsx": "",
      "src/orders/io/infra/mail.ts": "",
      "src/orders/io/infra-old/mail.ts": "",
      "src/orders/radio/send.ts": "",
      "src/orders-extra/io/send.ts": "",
    });
    const { sources } = defineProject({}).inspect({ root: app.root });
    const where = {
      under: "src/orders",
      segment: "io",
      except: ["src/orders/io/sender.ts", { under: "src/orders/io/infra" }],
    };
    const exact = files({
      ...where,
      except: [...where.except, { basename: "operations.public.ts" }],
    });
    const suffix = files({
      ...where,
      except: [...where.except, { endsWith: "operations.public.ts" }],
    });

    assert.deepEqual(
      sources.filter(exact).map(({ file }) => file),
      [
        "src/orders/io/infra-old/mail.ts",
        "src/orders/io/other-operations.public.ts",
        "src/orders/io/sender.tsx",
      ],
    );
    assert.deepEqual(
      sources.filter(suffix).map(({ file }) => file),
      ["src/orders/io/infra-old/mail.ts", "src/orders/io/sender.tsx"],
    );
  });

  await it("rejects ambiguous patterns and keeps literal route segments", () => {
    assert.throws(() => files({}), /Select a set/);
    assert.throws(() => files({ under: "src/orders/**" }), /literal/);
    assert.throws(() => files({ segment: "orders/io" }), /single path segment/);
    assert.throws(() => files({ except: ["src/orders/io"] }), /extension/);
    assert.throws(
      // @ts-expect-error Reject misspelled selector keys in nested exceptions.
      () => files({ except: [{ basname: "service.ts" }] }),
      /"basname".*basename[\s\S]*except\[0\]/,
    );
    assert.throws(
      () => files({ except: [{ under: "src", endsWith: ".test.ts" }] }),
      /one exception[\s\S]*except\[0\]/,
    );
    assert.doesNotThrow(() => files({ under: "src/routes/[order]" }));
  });
});

await describe("module selectors", async () => {
  await it("checks resolved paths and the original name even when an alias stops resolving", () => {
    using app = makeProject({
      "tsconfig.json": JSON.stringify({
        compilerOptions: { paths: { "@shop/read": ["./src/missing.ts"] } },
      }),
      "src/orders/read.public.ts": "export const read = 1;",
      "src/cart/use.ts": [
        'import "../orders/read.public.js";',
        'import "@shop/read";',
        'import "@shop/read-other";',
      ].join("\n"),
    });
    const group = defineRules({
      "cart/no-read": {
        kind: "forbid-import",
        target: moduleRef("src/orders/read.public.ts", "@shop/read"),
        message: (context) => `Inject ${getTarget(context)}.`,
      },
    });
    const { issues } = defineProject({ rules: [group] }).inspect({ root: app.root });
    const [resolved, missing] = issues;

    assert.equal(issues.length, 2);
    assert.equal(resolved?.code, "restricted_import");
    assert.equal(resolved.line, 1);
    assert.equal(
      resolved.message,
      "Inject src/orders/read.public.ts. Found ../orders/read.public.js",
    );
    assert.equal(missing?.code, "restricted_import");
    assert.equal(missing.line, 2);
    assert.match(missing.message, /^Inject @shop\/read\./);
    assert.equal(missing.boundary?.code, "unresolved_import");
  });
});
