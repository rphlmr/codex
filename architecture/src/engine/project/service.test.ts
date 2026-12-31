import assert from "node:assert/strict";
import * as fileSystem from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { makeProject, makeWorkspace } from "../../../test/project/fixture.ts";
import { createProjectService } from "./service.ts";

await describe("createProjectService", async () => {
  await it("should reuse a verified path only within one inspection", (context) => {
    using project = makeProject({ "src/catalog/read.ts": "" });
    const realpathSync = context.mock.fn(fileSystem.realpathSync);
    const { readProject } = createProjectService({ fileSystem: { ...fileSystem, realpathSync } });
    const file = "src/catalog/read.ts";
    const absolute = join(project.root, file);
    const input = { root: project.root, files: [file] };

    const first = readProject(input);
    const initial = realpathSync.mock.callCount();

    assert.equal(first.getCanonicalPath(absolute), file);
    assert.equal(first.getCanonicalPath(absolute), file);
    assert.equal(realpathSync.mock.callCount(), initial);

    const second = readProject({ root: project.root });
    const afterDiscovery = realpathSync.mock.callCount();

    assert.equal(second.getCanonicalPath(absolute), file);
    assert.equal(second.getCanonicalPath(absolute), file);
    assert.equal(realpathSync.mock.callCount(), afterDiscovery + 1);
  });

  await it("should resolve a changed symlink again and reject it as a canonical inventory entry", () => {
    using project = makeProject({ "src/catalog/one.ts": "", "src/catalog/two.ts": "" });
    const { readProject } = createProjectService({ fileSystem });
    const link = join(project.root, "src/catalog/current.ts");
    const next = join(project.root, "src/catalog/next.ts");
    const input = { root: project.root, files: ["src/catalog/one.ts", "src/catalog/two.ts"] };
    fileSystem.symlinkSync("one.ts", link);

    const first = readProject(input);
    assert.equal(first.getCanonicalPath(link), "src/catalog/one.ts");

    fileSystem.symlinkSync("two.ts", next);
    fileSystem.renameSync(next, link);
    const second = readProject(input);

    assert.equal(second.getCanonicalPath(link), "src/catalog/two.ts");
    assert.throws(
      () => readProject({ root: project.root, files: ["src/catalog/current.ts"] }),
      /canonical source path/,
    );
  });

  await it("should stop discovery and path lookups when the scan is cancelled", () => {
    using project = makeProject({ "src/catalog/read.ts": "" });
    const controller = new AbortController();
    const { readProject } = createProjectService({ fileSystem });
    const input = { root: project.root, files: ["src/catalog/read.ts"], signal: controller.signal };
    const discovered = readProject(input);
    const file = join(project.root, "src/catalog/read.ts");

    controller.abort();

    assert.throws(() => readProject(input), { name: "AbortError" });
    assert.throws(() => discovered.getConfig("src/catalog/read.ts"), { name: "AbortError" });
    assert.throws(() => discovered.getCanonicalPath(file), { name: "AbortError" });
    assert.throws(() => discovered.isFile(file), { name: "AbortError" });
    assert.deepEqual(readProject({ root: project.root }).files, input.files);
  });

  await it("should reject invalid package data with the path and the failing field", () => {
    using project = makeProject({ "package.json": "{", "src/main.ts": "" });
    const { readProject } = createProjectService({ fileSystem });

    assert.throws(() => readProject({ root: project.root }), /Invalid JSON in .*package\.json/);
    project.write("package.json", JSON.stringify({ workspaces: 1 }));
    assert.throws(() => readProject({ root: project.root }), /workspaces in .*package\.json/);
  });
});

await describe("project discovery", async () => {
  await it("should scan workspace and feature folders named like generated output", () => {
    using project = makeProject({
      "package.json": JSON.stringify({ workspaces: ["packages/*"] }),
      "packages/build/package.json": JSON.stringify({
        name: "tooling",
        exports: "./src/contract.ts",
      }),
      "packages/build/src/contract.ts": "export const version = 1;",
      "packages/build/dist/broken.js": "const = ;",
      "features/build/compile.ts": 'import "tooling";',
      "features/package/run.ts": 'import "../build/compile.js";',
    });

    const { issues, selected } = project.scan();

    assert.deepEqual(selected, [
      "features/build/compile.ts",
      "features/package/run.ts",
      "packages/build/src/contract.ts",
    ]);
    assert.deepEqual(
      issues.map(({ code }) => code),
      ["private_import"],
    );
  });

  await it("should distinguish a type declaration from a missing implementation", () => {
    using project = makeProject({
      "src/lib/empty.d.ts": "export declare const value: number;",
      "src/lib/read.ts": 'import type { value } from "./empty.js";\nimport "./empty.js";',
    });

    const { issues } = project.scan();

    assert.deepEqual(
      issues.map(({ line, code }) => [line, code]),
      [[2, "unresolved_import"]],
    );
  });

  await it("should verify the root package's named exports for workspace callers", () => {
    using project = makeProject({
      ...makeWorkspace(),
      "package.json": JSON.stringify({
        name: "studio",
        workspaces: ["apps/*", "packages/*"],
        exports: { ".": "./src/demo.ts" },
      }),
      "src/demo.ts": "export const demo = true;",
      "apps/editor/src/gallery/show.ts": 'import "studio";\nimport "studio/src/demo.js";',
    });

    const { issues, dependencies } = project.scan();

    assert.equal(
      dependencies.find(({ specifier }) => specifier === "studio")?.resolution,
      "package_export",
    );
    assert.deepEqual(
      issues.map(({ line, code }) => [line, code]),
      [[2, "package_boundary"]],
    );
  });
});
