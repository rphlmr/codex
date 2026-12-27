import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";

import { makeSource } from "../../test/definitions/fixture.ts";
import { makeProject } from "../../test/project/fixture.ts";
import { gitSources } from "./git.public.ts";
import { defineOwnership, markedOwners } from "./ownership.public.ts";
import { defineProject } from "./project.public.ts";
import { defineRules } from "./rules.public.ts";

await describe("ownership definitions", async () => {
  await it("distinguishes an owner's marker from its siblings and nested features", () => {
    const inventory = new Set([
      "src/cart/work.public.ts",
      "src/cart/lib/work.public.ts",
      "tools/mail/work.public.ts",
    ]);
    const group = markedOwners(inventory, { under: "src", marker: "work.public.ts" });

    for (const [file, owner, expected] of [
      ["src/cart/work.public.ts", "src/cart", [true, true]],
      ["src/cart/item.ts", "src/cart", [true, false]],
      ["src/cart/lib/work.public.ts", "src/cart", [true, false]],
      ["src/cart/child/a.ts", "src/cart/child", [false, false]],
      ["src/cart/work.public.ts", null, [false, false]],
      ["tools/mail/work.public.ts", "tools/mail", [false, false]],
      ["src/cart-old/a.ts", "src/cart-old", [false, false]],
    ] as const) {
      const source = makeSource({ file, owner });

      assert.deepEqual([group.files(source), group.marker(source)], expected, file);
    }

    assert.throws(
      () => markedOwners(inventory, { under: "src", marker: "work.test.ts" }),
      /implementation/,
    );
    assert.throws(
      () => markedOwners(inventory, { under: "src", marker: "lib/work.ts" }),
      /segment/,
    );
  });

  await it("selects only declared layers in the active ownership policy", () => {
    const { inLayer } = defineOwnership(new Set(), [
      { under: "api", by: "layer", layers: ["domain", "store"], standalone: ["startup"] },
      { under: "api/tasks", by: "folder" },
    ]);
    const domain = inLayer("domain");
    const both = inLayer(["domain", "store"]);

    assert.ok(domain(makeSource({ file: "api/cart/domain/read.ts" })));
    assert.ok(!domain(makeSource({ file: "api/cart/store/read.ts" })));
    assert.ok(both(makeSource({ file: "api/cart/store/read.ts" })));
    assert.ok(!both(makeSource({ file: "api/startup/domain/read.ts" })));
    assert.ok(!both(makeSource({ file: "api/tasks/mail/domain/read.ts" })));
    assert.ok(!both(makeSource({ file: "other/cart/domain/read.ts" })));
    assert.throws(() => inLayer(["domain", "storage"]), /Unknown ownership layer "storage"/);
    assert.throws(() => inLayer([]));
  });

  await it("uses the nearest folder group and stops before a layer or startup folder", () => {
    const { owner } = defineOwnership(new Set(), [
      {
        under: "app/jobs",
        by: "folder",
        groups: ["scheduled", "scheduled/nightly"],
        stopAt: ["domain", "startup"],
      },
      { under: "ui", by: "folder" },
    ]);

    assert.equal(owner("app/jobs/start.ts", null), "app/jobs");
    assert.equal(owner("app/jobs/one/helpers/read.ts", null), "app/jobs/one");
    assert.equal(owner("app/jobs/scheduled/index.ts", null), "app/jobs/scheduled");
    assert.equal(owner("app/jobs/scheduled/domain/read.ts", null), "app/jobs/scheduled");
    assert.equal(
      owner("app/jobs/scheduled/nightly/ship/db/send.ts", null),
      "app/jobs/scheduled/nightly/ship",
    );
    assert.equal(owner("app/jobs/startup/cron.ts", null), "app/jobs");
    assert.equal(owner("ui/card/private/read.ts", null), "ui/card");
    assert.equal(owner("app/jobs-extra/start.ts", "original"), "original");
    assert.equal(owner("shared/clock.ts", null), null);
  });

  await it("uses the full inventory for adjacent files and isolates nested roots and startup trees", () => {
    const inventory = new Set([
      "api/billing/checkout/domain/cart.ts",
      "api/billing/checkout/adapters/db.ts",
      "api/billing/refunds/application/send.ts",
      "api/start/domain/setup.ts",
      "api/imports/vendor/domain/item.ts",
    ]);
    const { owner } = defineOwnership(inventory, [
      {
        under: "api",
        by: "layer",
        layers: ["domain", "application", "adapters"],
        standalone: ["start"],
      },
      { under: "api/imports", by: "folder" },
    ]);

    assert.equal(owner("api/billing/checkout/adapters/db.ts", null), "api/billing/checkout");
    assert.equal(owner("api/billing/checkout/ports/items.ts", null), "api/billing/checkout");
    assert.equal(owner("api/billing/checkout/helper.ts", null), "api/billing/checkout");
    assert.equal(owner("api/billing/other/private/item.ts", null), "api/billing/other");
    assert.equal(owner("api/billing/refunds/helper.ts", null), "api/billing/refunds");
    assert.equal(owner("api/billing/index.ts", null), "api/billing");
    assert.equal(owner("api/start/domain/setup.ts", null), "api/start");
    assert.equal(owner("api/imports/vendor/domain/item.ts", null), "api/imports/vendor");
    assert.equal(owner("api/index.ts", null), "api");
  });

  await it("indexes untracked markers outside the scope once and keeps ignored files and tests out of owner discovery", () => {
    using app = makeProject({
      ".gitignore": "server/drafts/\n",
      "server/billing/cart/domain/item.ts": "",
      "server/billing/cart/adapters/store.public.ts": "export const store = 1;",
      "server/billing/cart/other/help.ts": "",
      "server/shipping/mock/domain/rate.test.ts": "invalid test source",
      "server/shipping/mock/helper.ts": "",
      "server/drafts/ignored.ts": "invalid source",
      "tools/architecture/ignored.ts": "invalid source",
    });
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
    );
    execFileSync("git", ["init", "--quiet"], { cwd: app.root, env });
    const inventory = { source: "git", exclude: ["tools/architecture"] } as const;
    const { implementations } = gitSources({ root: app.root, exclude: inventory.exclude });
    assert.ok(!implementations.has("server/shipping/mock/domain/rate.test.ts"));
    const project = defineProject({
      inventory,
      layout: {
        rootWorkspace: "package",
        production: "all",
        publicEntries: "standard",
        ownership: [{ under: "server", by: "layer", layers: ["domain", "adapters"] }],
        composition: [],
      },
      rules: ({ inLayer }) => [
        defineRules({
          "store/no-public-adapter": {
            kind: "keep-private",
            from: inLayer("adapters"),
            message: "Wire the store from startup.",
          },
        }),
      ],
    });

    const report = project.inspect({ root: app.root, scope: ["server/billing/cart/other"] });
    const owners = new Map(report.sources.map(({ file, owner }) => [file, owner]));

    assert.equal(owners.size, 5);
    assert.ok(owners.has("server/shipping/mock/domain/rate.test.ts"));
    assert.equal(owners.get("server/shipping/mock/helper.ts"), "server/shipping");
    assert.equal(owners.get("server/billing/cart/other/help.ts"), "server/billing/cart");
    assert.deepEqual(report.selected, ["server/billing/cart/other/help.ts"]);
    assert.deepEqual(report.issues, []);

    const full = project.inspect({ root: app.root });

    assert.equal(full.issues.length, 1);
    assert.equal(full.issues[0]?.code, "private_entry");
    assert.equal(full.issues[0].ruleId, "store/no-public-adapter");
  });

  await it("rejects ambiguous roots and groups that cannot be reached", () => {
    assert.throws(
      () =>
        defineOwnership(new Set(), [
          { under: "app", by: "folder", groups: ["jobs"], stopAt: ["jobs"] },
        ]),
      /unreachable/,
    );
    assert.throws(
      () =>
        defineOwnership(new Set(), [
          { under: "app", by: "folder" },
          { under: "app", by: "layer", layers: ["domain"] },
        ]),
      /Duplicate ownership.*app/,
    );
    assert.throws(
      () => defineOwnership(new Set(), [{ under: "app", by: "folder", groups: ["jobs/hourly"] }]),
      /parent folder "jobs"/,
    );
    assert.throws(() => defineOwnership(new Set(), [{ under: "app", by: "layer", layers: [] }]));
  });

  await it("recognizes layers directly under the root without treating tests as ownership markers", () => {
    const { owner } = defineOwnership(
      new Set([
        "src/orders/domain/entry.ts",
        "src/billing/sub/offers/domain/item.test.ts",
        "src/billing/sub/offers/domain/model.d.ts",
      ]),
      [
        { under: "src/orders", by: "layer", layers: ["domain"], standalone: ["startup"] },
        { under: "src/billing", by: "layer", layers: ["domain"] },
      ],
    );

    assert.equal(owner("src/orders/tasks/save.ts", null), "src/orders");
    assert.equal(owner("src/orders/startup/boot.ts", null), "src/orders/startup");
    assert.equal(owner("src/billing/sub/offers/helper.ts", null), "src/billing/sub");
    assert.equal(owner("src/billing/sub/tasks/save.ts", null), "src/billing/sub");
  });
});
