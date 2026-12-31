import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeProject } from "../../../test/project/fixture.ts";
import { getRole, indexSources } from "./contract.ts";

await describe("feature ownership", async () => {
  await it("should check product files whose names happen to contain part of a fixture marker", () => {
    using project = makeProject({
      "src/catalog/service.ts": "",
      "src/sports/latest-fixtures.ts": 'import "../catalog/service.ts";\nfunction show(a, b, c) {}',
      "src/contest-fixture-view/run.ts": 'import "../catalog/service.ts";',
      "src/sports/test-fixtures.ts": "invalid = ;",
      "src/sports/test-fixtures/seed.ts": "invalid = ;",
      "src/sports/team-fixture.ts": "invalid = ;",
      "src/sports/team.fixture.ts": "invalid = ;",
    });

    const report = project.scan({ rules: { maxParameters: 2 } });

    assert.deepEqual(report.selected, [
      "src/catalog/service.ts",
      "src/contest-fixture-view/run.ts",
      "src/sports/latest-fixtures.ts",
    ]);
    assert.deepEqual(
      report.issues.map(({ code }) => code),
      ["private_import", "private_import", "max_parameters"],
    );
  });

  await it("should isolate siblings immediately and only split a nested feature on a production entry", () => {
    const files = [
      "src/features/photos/contract.ts",
      "src/features/photos/internal/cache.ts",
      "src/features/photos/internal/test/debug.public.ts",
      "src/features/photos/print/render.public.tsx",
      "src/features/photos/print/ink/scale.ts",
      "src/features/photostream/load.ts",
      "src/main.ts",
    ];
    const layout = indexSources({ files, conventions: {}, workspaces: new Set() });

    assert.deepEqual(
      [...layout.values()].map((item) => item.owner),
      [
        "src/features/photos",
        "src/features/photos",
        "src/features/photos",
        "src/features/photos/print",
        "src/features/photos/print",
        "src/features/photostream",
        "src",
      ],
    );
  });

  await it("should protect both sides of a parent-child boundary and report incoming calls on a scoped scan", () => {
    using project = makeProject({
      "src/modules/music/play.ts": [
        'import "./audio/mix.public.js";',
        'import "./audio/codec.js";',
        'import "./internals/buffer.js";',
        'import "../art/contract.js";',
      ].join("\n"),
      "src/modules/music/audio/mix.public.ts": "export function mix() {}",
      "src/modules/music/audio/codec.ts": 'import type { Frame } from "../internals/buffer.js";',
      "src/modules/music/internals/buffer.ts": "export interface Frame {}",
      "src/modules/art/contract.ts": "export interface Image {}",
      "src/modules/books/read.ts": 'import "../music/internals/buffer.js";',
    });

    const { issues } = project.scan({ scope: ["src/modules/music/audio"] });

    assert.deepEqual(
      issues.map(({ code, file, line }) => [code, file, line]),
      [
        ["owner_cycle", "src/modules/music/audio/codec.ts", 1],
        ["private_import", "src/modules/music/audio/codec.ts", 1],
        ["private_import", "src/modules/music/play.ts", 2],
      ],
    );
    assert.equal(project.scan().issues.length, 4);
  });

  await it("should support a host convention without making all files at the same depth public", () => {
    using project = makeProject({
      "app/desk/jobs/night/run.ts": 'import "../day/start.js";\nimport "../day/entry.js";',
      "app/desk/jobs/day/start.ts": "export const key = 1;",
      "app/desk/jobs/day/entry.ts": "export function begin() {}",
    });

    const { issues, sources } = project.scan({
      isPublicFile: (file) => file.endsWith("/entry.ts"),
      owner: (file) => file.split("/").slice(0, 4).join("/"),
    });

    assert.equal(issues.length, 1);
    assert.equal(issues[0]?.target, "app/desk/jobs/day/start.ts");
    assert.equal(sources.at(-1)?.owner, "app/desk/jobs/night");
  });

  await it("requires an explicit true before granting public access", () => {
    const file = "src/billing/service.ts";
    // @ts-expect-error A JavaScript policy can return a truthy string.
    const role = getRole(file, () => "false");
    assert.equal(role, "internal");
    assert.equal(
      getRole(file, () => true),
      "entry",
    );
  });

  await it("should include incoming private imports when an entry splits a previously private directory", () => {
    using project = makeProject({
      "src/music/use.ts": 'import "./mix/balance.js";',
      "src/music/mix/balance.ts": "export const depth = 1;",
    });

    assert.deepEqual(project.scan().issues, []);
    project.write("src/music/mix/contract.ts", "export interface Mix {}");

    const { issues } = project.scan({ scope: ["src/music/mix/contract.ts"] });

    assert.equal(issues[0]?.code, "private_import");
    assert.equal(issues[0]?.file, "src/music/use.ts");
  });

  await it("should not merge existing owners when a new feature collection appears", () => {
    using project = makeProject({
      "src/orders/list.ts": 'import "../orders-archive/read.js";',
      "src/orders-archive/read.ts": "",
    });

    assert.equal(project.scan().issues[0]?.code, "private_import");
    project.write("src/features/rates/read.ts", "");
    assert.equal(project.scan().issues[0]?.code, "private_import");
  });

  await it("should protect plain top-level features without requiring a source directory", () => {
    using project = makeProject({
      "reviews/read.ts": 'import "../authors/key.js";',
      "authors/key.ts": "",
    });

    assert.equal(project.scan().issues[0]?.code, "private_import");
  });

  await it("should reject an empty owner instead of silently turning off a boundary", () => {
    using project = makeProject({ "src/list/show.ts": "" });

    assert.throws(() => project.scan({ owner: () => "" }), /Empty owner for src\/list\/show.ts/);
  });

  await it("should retain top-level owners after introducing src or a workspace", () => {
    using project = makeProject({
      "reader/use.ts": 'import "../author/private.js";',
      "author/private.ts": "export const name = 'example';",
    });

    const original = project.scan();
    project.write("src/main.ts", "");
    const withSource = project.scan();
    project.write("package.json", JSON.stringify({ workspaces: ["apps/*"] }));
    project.write("apps/blog/package.json", JSON.stringify({ name: "blog" }));
    const withWorkspace = project.scan();

    for (const result of [original, withSource, withWorkspace]) {
      assert.equal(result.issues[0]?.code, "private_import");
      assert.equal(result.issues[0]?.target, "author/private.ts");
    }
  });
});
await describe("feature directories", async () => {
  await it("should extend the default layout without losing siblings, workspaces or nested contracts", () => {
    const files = [
      "app/areas/cart/price/read.ts",
      "app/areas/cart/print/contract.ts",
      "app/areas/cart/print/paper.ts",
      "app/areas/catalog/service.ts",
      "src/cart/total.ts",
      "src/domains/catalog/service.ts",
      "apps/shop/domains/billing/pay.ts",
      "apps/shop/src/features/session/token.ts",
      "apps/shop/src/modules/orders/save.ts",
    ];

    const layout = indexSources({
      files,
      conventions: { featuresIn: ["./app/areas/"] },
      workspaces: new Set(["apps/shop"]),
    });

    assert.deepEqual(
      [...layout.values()].map(({ owner }) => owner),
      [
        "app/areas/cart",
        "app/areas/cart/print",
        "app/areas/cart/print",
        "app/areas/catalog",
        "src/cart",
        "src/domains/catalog",
        "apps/shop/domains/billing",
        "apps/shop/src/features/session",
        "apps/shop/src/modules/orders",
      ],
    );
  });

  await it("should replace standard directories only on explicit request and retain public file markers", () => {
    const files = [
      "app/areas/cart/items/read.ts",
      "src/catalog/service.ts",
      "src/orders/contract.ts",
      "src/orders/publication/run.ts",
      "src/composition/main.ts",
      "app/start/main.ts",
    ];
    const layout = indexSources({
      files,
      conventions: {
        featuresIn: { only: ["app/areas"] },
        wireServicesIn: { only: ["app/start"] },
      },
      workspaces: new Set(),
    });

    assert.deepEqual(
      [...layout.values()].map(({ owner }) => owner),
      ["app/areas/cart", null, "src/orders", "src/orders", null, null],
    );
    assert.equal(layout.get("src/composition/main.ts")?.composition, null);
    assert.equal(layout.get("app/start/main.ts")?.composition, "app/start");
  });

  await it("should check incoming imports when an alternative public file creates a nested feature", () => {
    using project = makeProject({
      "app/areas/catalog/price/api.ts": "export const rate = 1;",
      "app/areas/catalog/price/tax.ts": "export const tax = 2;",
      "app/areas/catalog/show.ts": 'import "./price/api.ts";\nimport "./price/tax.ts";',
      "app/areas/cart/add.ts": 'import "../catalog/contract.ts";',
      "app/areas/catalog/contract.ts": "",
    });

    const report = project.scan({
      featuresIn: ["app/areas"],
      isPublicFile: (file) => file.endsWith("/api.ts"),
      scope: ["app/areas/catalog/price/api.ts"],
    });

    assert.deepEqual(
      report.issues.map(({ code, file, line }) => [code, file, line]),
      [["private_import", "app/areas/catalog/show.ts", 2]],
    );
    assert.equal(
      report.sources.find(({ file }) => file.endsWith("/contract.ts"))?.role,
      "internal",
    );
  });
});
