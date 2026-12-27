import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeImport, makeSource } from "../../test/definitions/fixture.ts";
import { definePortableModule } from "./portable.public.ts";
import { defineProject } from "./project.public.ts";
import { defineRules, restrictImports } from "./rules.public.ts";
import { definePaths } from "./selectors.public.ts";
import { createFixture } from "./testing.public.ts";

await describe("projects with a shared inventory", async () => {
  await it("uses the current checkout once per scan, with markers and layers outside the scope", () => {
    const file = "api/mail/domain/send.ts";
    const source = {
      [file]: 'import "driver";\nimport "node:timers";',
      "scratch/skip.ts": "const =",
    };
    using marked = createFixture({
      inventory: "git",
      files: { ...source, "api/mail/job.public.ts": "" },
    });
    using plain = createFixture({ inventory: "git", files: source });
    let calls = 0;
    const project = defineProject({
      inventory: { source: "git", exclude: ["scratch"] },
      layout: {
        rootWorkspace: "package",
        production: "all",
        publicEntries: "standard",
        ownership: [{ under: "api", by: "layer", layers: ["domain"] }],
        composition: [],
      },
      rules: ({ inLayer, markedOwners }) => {
        calls++;
        const job = markedOwners({ under: "api", marker: "job.public.ts" });

        return [
          defineRules("forbid-import", {
            "domain/no-driver": {
              from: inLayer("domain"),
              target: "driver",
              message: "Inject storage.",
            },
            "job/no-clock": { from: job.files, target: "node:timers", message: "Inject time." },
          }),
        ];
      },
    });

    const report = project.inspect({ root: marked.root, scope: [file] });
    assert.equal(calls, 1);
    assert.deepEqual(report.selected, [file]);
    assert.deepEqual(
      report.issues.map((item) => "ruleId" in item && item.ruleId),
      ["domain/no-driver", "job/no-clock"],
    );
    assert.equal(report.sources.find((candidate) => candidate.file === file)?.owner, "api/mail");
    assert.equal(project.inspect({ root: plain.root }).issues.length, 1);
    assert.equal(calls, 2);
  });

  await it("rejects ambiguous inventories, async groups and missing layers", () => {
    using fixture = createFixture({ inventory: "git", files: { "src/index.ts": "" } });
    const check = (definition: unknown) =>
      // @ts-expect-error Exercise JavaScript project validation with unchecked input.
      defineProject(definition).inspect({ root: fixture.root });
    const inventory = { source: "git" };
    assert.throws(() => check({ inventory, files: [] }), /inventory/);
    assert.throws(() => check({ inventory, owner: () => null }), /inventory/);
    assert.throws(() => check({ inventory: { ...inventory, root: "../" } }), /root/);
    assert.throws(() => check({ inventory: { source: "gti" } }), /git/);
    assert.throws(() => check({ ownership: [] }), /ownership/);
    assert.throws(() => check({ inventory, rules: async () => [] }), /synchronous/);
    assert.throws(() => check({ inventory, rules: () => undefined }), /rules/);
    assert.throws(
      () =>
        defineProject({
          inventory: { source: "git" },
          rules: ({ inLayer }) => {
            inLayer("storage");
            return [];
          },
        }).inspect({ root: fixture.root }),
      /ownership layers/,
    );
  });

  await it("skips an optional missing registry and checks an existing one even outside the scope", () => {
    const entry = "src/jobs/a.public.ts";
    const registry = "src/composition/registry.ts";
    const source = { [entry]: 'import { task } from "jobs";' };
    const check = (optional: boolean, text?: string) => {
      const tasks = defineRules("require-registration", {
        "jobs/register": {
          target: "jobs",
          members: ["task"],
          registry,
          ...(optional ? { when: "registry-exists" as const } : {}),
          message: "Register the task.",
        },
      });
      const project = defineProject({ rules: [tasks] });
      using app = createFixture({
        files: text === undefined ? source : { ...source, [registry]: text },
      });
      return project.inspect({ root: app.root, scope: [entry] }).issues.map((issue) => issue.code);
    };

    assert.deepEqual(check(false), ["missing_registration"]);
    assert.deepEqual(check(true), []);
    assert.deepEqual(check(true, ""), ["missing_registration"]);
    assert.deepEqual(check(true, 'import type { Job } from "../jobs/a.public.js";'), [
      "missing_registration",
    ]);
    assert.deepEqual(check(true, 'import "../jobs/a.public.js";'), []);
  });
});

await describe("sharing one policy", async () => {
  await it("preserves literal paths, local exceptions, runtime selections and group order", () => {
    const paths = definePaths("ui/[id]", { bridge: "adapters/bridge.ts", view: "view.ts" });
    assert.equal(paths.bridge, "ui/[id]/adapters/bridge.ts");
    assert.ok(Object.isFrozen(paths));
    const restrictions = restrictImports(
      { under: "ui/[id]", phase: "runtime" },
      {
        "ui/raw": {
          except: [paths.bridge],
          target: "channel",
          members: ["send"],
          message: "Use the bridge.",
        },
        "ui/blocked": { target: "driver", message: "Use a port." },
      },
    );
    const project = defineProject({ rules: [restrictions] });
    using app = createFixture({
      files: {
        [paths.bridge]: 'import { send } from "channel";\nimport "driver";',
        [paths.view]:
          'import { send as go } from "channel";\nimport { type send, start } from "channel";',
        "ui/id/view.ts": 'import "driver";',
      },
    });

    assert.deepEqual(Object.keys(restrictions), ["ui/raw", "ui/blocked"]);
    assert.deepEqual(
      project
        .inspect({ root: app.root })
        .issues.map((issue) => [issue.file, issue.line, "ruleId" in issue && issue.ruleId]),
      [
        [paths.bridge, 2, "ui/blocked"],
        [paths.view, 1, "ui/raw"],
      ],
    );
  });

  await it("rejects invalid roots, undeclared defaults and attempts to replace inherited fields", () => {
    assert.throws(() => definePaths("/abs", { view: "view.ts" }), /relative/);
    assert.throws(() => definePaths("ui", {}), /named path/);
    assert.throws(() => definePaths("ui", { " ": "view.ts" }));
    assert.equal(definePaths("ui", { ["__proto__"]: "view.ts" })["__proto__"], "ui/view.ts");
    assert.throws(() => definePaths("ui", { view: "../view.ts" }), /relative/);
    // @ts-expect-error Import defaults cannot set members.
    assert.throws(() => restrictImports({ under: "ui", members: [] }, {}), /members/);
    for (const change of [{ from: () => true }, { phase: "type" }, { kind: "keep-private" }]) {
      assert.throws(
        () =>
          restrictImports(
            { under: "ui" },
            {
              // @ts-expect-error Individual rules cannot replace inherited fields.
              "ui/send": { target: "send", message: "Use a port.", ...change },
            },
          ),
        /ui\/send/,
      );
    }
    assert.throws(
      () =>
        restrictImports(
          { under: "ui" },
          {
            "ui/send": { target: "send", except: [], message: "Use a port." },
          },
        ),
      /except/,
    );
  });

  await it("shares exact files and exact package names without permitting subpaths or lookalikes", () => {
    const module = definePortableModule({ files: ["src/items.ts"], dependencies: ["shapes"] });
    const { from, target } = module.imports;

    assert.ok(from(makeSource({ file: "src/items.ts" })));
    assert.ok(!from(makeSource({ file: "src/items.test.ts" })));
    assert.ok(!target(makeImport({ dependency: { specifier: "shapes" } })));
    assert.ok(target(makeImport({ dependency: { specifier: "shapes/private" } })));
    assert.ok(target(makeImport({ dependency: { specifier: "shapes-extra" } })));
    assert.ok(target(makeImport({ dependency: { specifier: "src/items.ts" } })));
    assert.ok(
      target(
        makeImport({
          dependency: { specifier: "shapes", target: "src/private.ts", resolution: "source" },
        }),
      ),
    );
    assert.ok(
      !target(makeImport({ dependency: { specifier: "./items.js", target: "src/items.ts" } })),
    );
    assert.ok(target(makeImport({ dependency: { specifier: "./missing.js", phase: "type" } })));
    assert.throws(() => definePortableModule({ files: [] }));
    assert.throws(() =>
      definePortableModule({ files: ["src/items.ts"], dependencies: ["shapes/private"] }),
    );
    assert.ok(Object.isFrozen(definePortableModule({ files: ["src/items.ts"] }).dependencies));
  });

  await it("checks actual alias resolution before trusting a portable package or source name", () => {
    const file = "src/paint/brush.ts";
    const paint = definePortableModule({ files: [file], dependencies: ["palette"] });
    const policy = defineRules("forbid-import", {
      "paint/portable": { ...paint.imports, message: "Only portable sources." },
    });
    using app = createFixture({
      files: {
        "tsconfig.json": JSON.stringify({
          compilerOptions: {
            module: "ESNext",
            moduleResolution: "Bundler",
            paths: { palette: ["./src/host/storage.ts"] },
          },
        }),
        "src/host/storage.ts": "export type Amount = number;",
        [file]: 'import type { Amount } from "palette";\nimport "src/paint/brush.ts";',
      },
    });

    const report = defineProject({ rules: [policy] }).inspect({ root: app.root, scope: [file] });
    assert.deepEqual(
      report.dependencies.map(({ resolution, target }) => [resolution, target]),
      [
        ["source", "src/host/storage.ts"],
        ["external", null],
      ],
    );
    assert.deepEqual(
      report.issues.map((issue) => [
        issue.line,
        issue.code,
        "ruleId" in issue && issue.ruleId,
        "boundary" in issue ? issue.boundary?.code : undefined,
      ]),
      [
        [1, "restricted_import", "paint/portable", "private_import"],
        [2, "restricted_import", "paint/portable", undefined],
      ],
    );
  });
});
