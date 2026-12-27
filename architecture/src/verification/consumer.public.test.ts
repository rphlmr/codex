import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { definePortableModule } from "../definitions/portable.public.ts";
import { createFixture } from "../definitions/testing.public.ts";
import { verifyConsumer } from "./consumer.public.ts";

const files = {
  "packages/paint/package.json": JSON.stringify({
    name: "@demo/paint",
    type: "module",
    exports: "./api.ts",
  }),
  "packages/paint/api.ts": "export const brush = () => 'green';",
  "fixtures/consumer.ts":
    'import { brush } from "@demo/paint"; if(brush()!=="green") throw Error("Unexpected paint");',
};
const settings = { entry: "fixtures/consumer.ts", workspaces: ["packages/paint"] };
const kernel = definePortableModule({ files: ["packages/paint/api.ts"] });

await describe("isolated consumer", async () => {
  await it("compiles and runs the declared workspace with a package export and a strict type contract", () => {
    using checkout = createFixture({ files });
    verifyConsumer(kernel, { ...settings, root: checkout.root, runtime: "node" });
  });

  await it("allows relative TypeScript imports with the Node runtime", () => {
    using app = createFixture({
      files: {
        "core/api.ts": "export const n = 1;",
        "fixtures/check.ts":
          'import { n } from "./core/api.ts"; if(n !== 1) throw Error("Wrong value");',
      },
    });
    verifyConsumer(definePortableModule({ files: ["core/api.ts"] }), {
      root: app.root,
      entry: "fixtures/check.ts",
      runtime: "node",
    });
  });

  await it("requires a runtime to execute the fixture and reports its failure separately", () => {
    using app = createFixture({
      files: {
        ...files,
        [settings.entry]: 'import "@demo/paint"; throw Error("Intentional runtime failure");',
      },
    });
    const options = { ...settings, root: app.root };
    verifyConsumer(kernel, options);
    assert.throws(
      () => verifyConsumer(kernel, { ...options, runtime: "node" }),
      /Intentional runtime failure/,
    );
  });

  await it("rejects a type error, a missing source and an unused file even when the remaining sources compile", () => {
    using app = createFixture({
      files: {
        ...files,
        "packages/paint/extra.ts": "export const extra = 1;",
        "fixtures/bad.ts": 'import { brush } from "@demo/paint"; const value: number = brush();',
      },
    });
    const options = { ...settings, root: app.root };
    assert.throws(() => verifyConsumer(kernel, { ...options, entry: "fixtures/bad.ts" }), /TS2322/);
    const missing = definePortableModule({ files: ["packages/paint/missing.ts"] });
    assert.throws(() => verifyConsumer(missing, options), /missing\.ts/);
    const unused = definePortableModule({ files: [...kernel.files, "packages/paint/extra.ts"] });
    assert.throws(() => verifyConsumer(unused, options), /every declared source/);
  });

  await it("excludes unlisted sibling files and refuses symlink escapes", () => {
    using external = createFixture({
      files: { "other.ts": "export const brush = () => 'green';" },
    });
    using checkout = createFixture({
      files: {
        ...files,
        "packages/paint/api.ts": 'export {brush} from "./other.js";',
        "packages/paint/other.ts": "export const brush = () => 'green';",
      },
    });
    const options = { ...settings, root: checkout.root };
    assert.throws(() => verifyConsumer(kernel, options), /other\.js/);
    symlinkSync(join(external.root, "other.ts"), join(checkout.root, "alias.ts"));
    assert.throws(
      () => verifyConsumer(definePortableModule({ files: ["alias.ts"] }), options),
      /inside the project/,
    );
    assert.throws(() => verifyConsumer(kernel, { ...options, entry: "../check.ts" }), /relative/);
  });

  await it("supports JavaScript consumers and flags JSX when the requested runtime cannot load it", () => {
    using app = createFixture({
      files: {
        "core/api.js": "export const n = 1;",
        "fixtures/check.js":
          'import { n } from "./core/api.js"; if(n !== 1) throw Error("Wrong value");',
      },
    });
    const module = definePortableModule({ files: ["core/api.js"] });
    verifyConsumer(module, { root: app.root, entry: "fixtures/check.js", runtime: "node" });
    assert.throws(
      () =>
        verifyConsumer(module, { root: app.root, entry: "fixtures/check.tsx", runtime: "node" }),
      /JSX/,
    );
  });

  await it("refuses a temporary folder that could inherit undeclared packages", () => {
    using app = createFixture({
      files: { ...files, "node_modules/ambient/index.js": "export const a = 1;", "tmp/marker": "" },
    });
    const tmp = join(app.root, "tmp");
    const location = new URL("./consumer.public.ts", import.meta.url).href;
    const source = `import {verifyConsumer} from ${JSON.stringify(location)};
      verifyConsumer(${JSON.stringify(kernel)}, ${JSON.stringify({ ...settings, root: app.root })});`;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", source], {
      env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp, NODE_TEST_CONTEXT: undefined },
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /undeclared packages/);
  });
});
