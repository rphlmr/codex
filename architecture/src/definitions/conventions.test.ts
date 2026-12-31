import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeProject, makeWorkspace } from "../../test/project/fixture.ts";
import { defineProject } from "./project.public.ts";
import { defineRules } from "./rules.public.ts";
import { files } from "./selectors.public.ts";

const entry = "src/paint/brush.public.ts";
const from = "src/paint/palette.ts";
const palette =
  "export const red = { secret: 42 }, blue = 2; export type Shade = number; export type red = Shade;";
const permission = { entry, from, members: ["red"] };
const load = {
  file: "src/paint/preview.ts",
  kind: "import",
  reason: "Check the selected theme at runtime.",
} as const;

await describe("public re-export conventions", async () => {
  await it("uses the resolved path and exported name, independently of other imported names and spelling", () => {
    using app = makeProject({
      "tsconfig.json": JSON.stringify({
        compilerOptions: { paths: { "@paint": ["./src/paint/palette.ts"] } },
      }),
      [from]: palette,
      [entry]: 'import { red as ink, blue } from "@paint"; export { ink as red };',
      "src/paint/pen.public.ts": 'export { red, blue } from "./palette.js";',
      "src/paint/other.ts": 'export { red } from "./palette.js";',
      "src/paint/paper.public.ts": 'export { red } from "./palette.js";',
    });
    const adapters = files({ only: [entry, "src/paint/pen.public.ts", "src/paint/other.ts"] });
    const conventions = { allowReexports: [{ entry: adapters, from, members: ["red", "blue"] }] };
    const strict = app.scan();
    const custom = defineProject({ conventions }).inspect({ root: app.root });

    assert.equal(strict.issues.length, 3);
    assert.deepEqual(
      custom.issues,
      strict.issues.filter(({ file }) => file === "src/paint/paper.public.ts"),
    );
    assert.deepEqual(custom.sources, strict.sources);
    assert.deepEqual(custom.dependencies, strict.dependencies);
    assert.deepEqual(custom.selected, strict.selected);
    assert.equal(
      custom.sources.find((source) => source.file === "src/paint/other.ts")?.role,
      "internal",
    );
    assert.deepEqual(custom.reviews, []);
  });

  await it("requires a complete list of named runtime bindings from their immediate module", () => {
    const variants = [
      'export { blue } from "./palette.js";',
      'export { red as ink } from "./palette.js";',
      'export { blue as red } from "./palette.js";',
      'export { red } from "./other.js";',
      'export { red, blue } from "./palette.js";',
      'export * from "./palette.js";',
      'export * as red from "./palette.js";',
      'export type { Shade } from "./palette.js";',
      'export { type Shade, red } from "./palette.js";',
      'import { red } from "./palette.js"; const local = 1; export { red, local };',
      'import { red } from "./palette.js"; export default red;',
      'import { red as ink } from "./palette.js"; export const red = ink;',
      'import { red as ink } from "./palette.js"; const copy = ink.secret; export { copy as red };',
      'import type { Shade as copy } from "./other.js"; import { red as ink } from "./palette.js"; const copy = ink.secret; export { copy as red };',
      'import { type red as copy, red as ink } from "./palette.js"; const copy = ink.secret; export { copy as red };',
      'import * as p from "./palette.js"; const red = p.red; export { red };',
      'import { red } from "./palette.js"; module.exports = { red };',
      'exports.red = require("./palette.js").red;',
      'export { red } from "external";',
      'export { red } from "./missing.js";',
    ];
    const entries = Object.fromEntries(
      variants.map((text, i) => [`src/paint/variant-${i}.public.ts`, text]),
    );
    using app = makeProject({ ...entries, [from]: palette, "src/paint/other.ts": palette });
    const strict = app.scan();
    const custom = app.scan({
      conventions: {
        allowReexports: [{ entry: files({ under: "src/paint" }), from, members: ["red", "Shade"] }],
      },
    });

    assert.deepEqual(custom, strict);
    const forwards = strict.issues.filter(({ code }) => code === "public_forward");
    assert.deepEqual(forwards.map(({ file }) => file).toSorted(), Object.keys(entries).toSorted());
    assert.equal(strict.issues.filter(({ code }) => code === "unresolved_import").length, 1);
    assert.ok(forwards.every((issue) => !("bindings" in issue) && !("kind" in issue)));
  });

  await it("preserves local export lists, independent type alias checks and the old spelling", () => {
    using app = makeProject({
      [from]: palette,
      [entry]: [
        'import type { Shade } from "./palette.js";',
        "export type Tone = Shade;",
        "const red = 1; export { red };",
      ].join("\n"),
    });
    const legacy = defineProject({ publicTypeAliases: "forbid" }).inspect({ root: app.root });
    const project = defineProject({
      conventions: { publicTypeAliases: "forbid", allowReexports: [permission] },
    });
    assert.deepEqual(project.inspect({ root: app.root }), legacy);
    assert.deepEqual(
      legacy.issues.map(({ code }) => code),
      ["public_type_alias", "public_list"],
    );
    assert.deepEqual(
      app.scan().issues.map(({ code }) => code),
      ["public_list"],
    );
  });

  await it("still checks private edges, named rules and cycles in full and scoped reports", () => {
    const other = "src/ink/palette.ts";
    using app = makeProject({
      [entry]: 'export { red } from "../ink/palette.js";',
      [other]: 'import "../paint/brush.public.js"; export const red = 1;',
    });
    const restriction = defineRules("forbid-import", {
      "paint/no-ink": { target: other, members: ["red"], message: "Use a color input." },
    });
    const rules = [restriction];
    const project = defineProject({
      rules,
      conventions: { allowReexports: [{ ...permission, from: other }] },
    });
    function verify(scope: string[], cycle: "file_cycle" | "owner_cycle") {
      const strict = defineProject({ rules }).inspect({ root: app.root, scope });
      const report = project.inspect({ root: app.root, scope });
      assert.deepEqual(report, {
        ...strict,
        issues: strict.issues.filter(({ code }) => code !== "public_forward"),
      });
      const finding = report.issues.find(({ code }) => code === "restricted_import");
      assert.ok(finding && "boundary" in finding);
      assert.equal(finding.boundary?.code, "private_import");
      assert.equal(finding.ruleId, "paint/no-ink");
      assert.ok(report.issues.some(({ code }) => code === cycle));
    }

    for (const scope of [[], [entry], [other]]) {
      verify(scope, "file_cycle");
    }

    app.write(other, palette);
    app.write("src/ink/print.ts", 'import "../paint/brush.public.js";');
    for (const scope of [[], [entry], [other]]) {
      verify(scope, "owner_cycle");
    }
  });

  await it("cannot authorize test, startup or cross-workspace imports", () => {
    const api = "apps/editor/src/view/contract.ts";
    const targets = [
      "apps/editor/src/view/theme.test.ts",
      "apps/editor/src/composition/start.public.ts",
      "packages/labels/src/colors.ts",
    ] as const;
    using app = makeProject({
      ...makeWorkspace(),
      [api]: [
        'export { red } from "./theme.test.js";',
        'export { blue } from "../composition/start.public.js";',
        'export { green } from "../../../../packages/labels/src/colors.js";',
      ].join("\n"),
      [targets[0]]: palette,
      [targets[1]]: palette,
      [targets[2]]: "export const green = 1;",
    });
    const allowReexports = targets.map((path) => ({
      entry: api,
      from: path,
      members: ["red", "blue", "green"],
    }));
    const result = app.scan({ conventions: { allowReexports } });
    assert.deepEqual(
      result.issues.map(({ code }) => code),
      ["test_import", "composition_import", "package_boundary"],
    );
  });
});

await describe("computed imports", async () => {
  await it("reviews an exact file and call kind, keeps literals in the graph and never invents a target", () => {
    using app = makeProject({
      [load.file]: ['import("./palette.js");', "import(theme);", "require(theme);"].join("\n"),
      [from]: palette,
      "src/paint/more.ts": "import(theme);",
    });
    const strict = app.scan();
    const project = defineProject({ conventions: { reviewDynamicImports: [load] } });
    const result = project.inspect({ root: app.root });
    assert.equal(strict.issues.length, 3);
    assert.ok(
      strict.issues.every((issue) => issue.code === "dynamic_import" && !("kind" in issue)),
    );
    assert.deepEqual(
      result.issues,
      strict.issues.filter((issue) => issue.line !== 2),
    );
    assert.deepEqual(result.dependencies, strict.dependencies);
    assert.equal(result.dependencies.length, 1);
    assert.deepEqual(result.reviews, [
      {
        file: load.file,
        line: 2,
        column: 1,
        code: "dynamic_import",
        kind: "import",
        reason: load.reason,
        message: `The target of import() is unknown. Verify it at runtime. ${load.reason}`,
      },
    ]);
    assert.deepEqual(
      project.inspect({ root: app.root, scope: [load.file] }).reviews,
      result.reviews,
    );
    assert.deepEqual(project.inspect({ root: app.root, scope: [from] }).reviews, []);
    assert.deepEqual(project.inspect({ root: app.root }), result);
  });

  await it("blocks every ambiguous call without consuming a permission by source order", () => {
    using app = makeProject({ [load.file]: "import(a); import(b); require(c);" });
    const project = defineProject({
      conventions: { reviewDynamicImports: [load, { ...load, kind: "require" }] },
    });
    const result = project.inspect({ root: app.root });
    assert.deepEqual(
      result.issues.map(({ code, column }) => [code, column]),
      [
        ["dynamic_import", 1],
        ["dynamic_import", 12],
      ],
    );
    assert.ok(result.issues.every(({ message }) => message.includes("Multiple")));
    assert.equal(result.reviews.length, 1);
    assert.equal(result.reviews[0]?.column, 23);
    app.write(load.file, "require(a); require(b);");
    assert.equal(project.inspect({ root: app.root }).issues.length, 2);
    app.write(load.file, 'require("./absent.js");');
    const changed = project.inspect({ root: app.root });
    assert.deepEqual(changed.reviews, []);
    assert.deepEqual(
      changed.issues.map(({ code }) => code),
      ["unresolved_import"],
    );
  });
});

await describe("convention validation", async () => {
  await it("rejects broad controls, partial permissions, duplicate reviews and invalid selectors", () => {
    using app = makeProject({ [entry]: 'export { red } from "./palette.js";', [from]: palette });
    // @ts-expect-error Exercise the JavaScript entry point with unchecked conventions.
    const check = (options: unknown) => defineProject(options).inspect({ root: app.root });
    const bad = (conventions: unknown) => check({ conventions });

    for (const options of [
      { private_import: "off" },
      { dynamic_import: "off" },
      { allowReexports: true },
      { reviewDynamicImports: "ignore" },
      { owner: () => null },
      { publicTypeAliases: "warn" },
    ]) {
      assert.throws(() => bad(options), /conventions/);
    }

    for (const override of [
      { entry: "src/**" },
      { entry: async () => true },
      { entry: () => "yes" },
      { entry: () => Promise.resolve(true) },
      { from: "../other.ts" },
      { from: "*.ts" },
      { from: "lib.d.ts" },
      { members: [] },
      { members: ["*"] },
      { members: ["default"] },
      { members: [" "] },
      { member: "red" },
    ]) {
      assert.throws(
        () => bad({ allowReexports: [{ ...permission, ...override }] }),
        /allowReexports/,
      );
    }

    for (const override of [
      { file: "src/**" },
      { file: () => true },
      { reason: "" },
      { reason: " " },
      { kind: "load" },
      { line: 42 },
    ]) {
      assert.throws(
        () => bad({ reviewDynamicImports: [{ ...load, ...override }] }),
        /reviewDynamicImports/,
      );
    }

    assert.throws(() => bad({ reviewDynamicImports: [load, load] }), /only one review/);
    assert.throws(
      () => check({ publicTypeAliases: "forbid", conventions: {} }),
      /conventions.publicTypeAliases/,
    );
  });
});
