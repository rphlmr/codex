import assert from "node:assert/strict";
import { dirname } from "node:path";
import { describe, it } from "node:test";

import type { ImportContext, Source } from "./model/contract.ts";
import { makeProject } from "../../test/project/fixture.ts";
import { inspectConfigured, inspectProject } from "./inspect.public.ts";

const coreOwners = new Set(["engine/ownership", "engine/cycles", "engine/model", "engine/rules"]);

function isCore(source: Source) {
  return (
    source.file === "engine/analyze.ts" || (source.owner !== null && coreOwners.has(source.owner))
  );
}

function restrictCore({ from, to, dependency }: ImportContext) {
  if (isCore(from) && !(to && isCore(to))) {
    return `Pass in the facts needed by ${from.file} instead of importing ${dependency.specifier}.`;
  }

  if (
    from.owner === "engine/project" &&
    from.file !== "engine/project/scan.public.ts" &&
    dependency.phase === "runtime" &&
    /^(node:)?fs(\/promises)?$/.test(dependency.specifier)
  ) {
    return "Pass filesystem access through the project service.";
  }

  return null;
}

await describe("project inspection", async () => {
  await it("should accept evidence collectors that predate source check counts", () => {
    using app = makeProject({
      "src/read.ts": "// eslint-disable-next-line\nexport const data = 1;",
    });
    const options = { root: app.root, rules: { noLintDisable: true } };
    const evidence = {
      cycles: [],
      imports: new Map(),
      aliases: new Map(),
      outputs: new Map(),
      restricted: new Map(),
      subjects: new Map(),
    };
    const result = inspectConfigured({ options, evidence });

    assert.equal(result.issues[0]?.code, "lint_disable");
    assert.deepEqual(result, inspectProject(options));
  });

  await it("binds only owners and rules after discovery and protects the full inventory", () => {
    using app = makeProject({ "src/a.ts": "", "src/b.ts": "" });
    const options = { root: app.root, scope: ["src/a.ts"] };
    const result = inspectProject(options, (files) => {
      assert.deepEqual(files, ["src/a.ts", "src/b.ts"]);
      assert.throws(() => files.splice(1), TypeError);
      return { owner: () => "project" };
    });
    assert.equal(result.sources.length, 2);
    assert.equal(result.selected.length, 1);
    assert.ok(result.sources.every((source) => source.owner === "project"));
    for (const key of ["featuresIn", "rootWorkspace", "allowWiring", "overrides", "extends"]) {
      const afterDiscovery = { [key]: key === "rootWorkspace" ? "container" : [], rules: {} };
      assert.throws(() => inspectProject(options, () => afterDiscovery), new RegExp(key));
    }
  });

  await it("should keep the rule engine independent of the filesystem, compiler and application entry points", () => {
    const { sources, issues } = inspectProject({
      root: dirname(import.meta.dirname),
      featuresIn: ["engine"],
      restrict: restrictCore,
    });

    assert.deepEqual(
      new Set(sources.filter(isCore).map(({ owner }) => owner)),
      new Set(["engine", ...coreOwners]),
    );

    assert.deepEqual(issues, []);
  });

  await it("should enforce that policy on the same graph as built-in rules", () => {
    using project = makeProject({
      "engine/ownership/check.ts": [
        'import type { Fact } from "../model/contract.js";',
        'import { readFile } from "node:fs";',
        'import { scan } from "../project/service.js";',
      ].join("\n"),
      "engine/model/contract.ts": "export interface Fact {}",
      "engine/project/service.ts": 'import "node:fs"; export function scan() {}',
    });

    const { issues } = project.scan({ featuresIn: ["engine"], restrict: restrictCore });

    assert.deepEqual(
      issues.map(({ file, line, code }) => [file, line, code]),
      [
        ["engine/ownership/check.ts", 2, "policy"],
        ["engine/ownership/check.ts", 3, "policy"],
        ["engine/ownership/check.ts", 3, "private_import"],
        ["engine/project/service.ts", 1, "policy"],
      ],
    );
  });
});

await describe("import policies", async () => {
  await it("should identify escaped namespaces without confusing a shadowed name for an import", () => {
    using project = makeProject({
      "src/ui/panel.ts": [
        'import * as display from "display";',
        "const copy = { display };",
        'import * as panel from "panel";',
        "function render(panel: string) { return { panel }; }",
        'import * as theme from "theme";',
        "const title = theme.title;",
        'import { read as load } from "storage";',
      ].join("\n"),
    });

    const { issues } = project.scan({
      restrict({ dependency }) {
        const denied = dependency.selections.some(({ name }) => name === "read" || name === null);

        return denied ? "Import a permitted member explicitly." : null;
      },
    });

    assert.deepEqual(
      issues.map(({ line }) => line),
      [1, 7],
    );
  });
});
