import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createFixture } from "../definitions/testing.public.ts";
import { verifyLint } from "./lint.public.ts";

const files = { "src/edge.ts": "export const a = 1;", "src/other.ts": "export const b = 2;" };
const expected = { file: "src/edge.ts", code: "demo/import", help: "Use a port" };

// Exercise the adapter's CLI protocol without making Oxlint a starter dependency.
function linter(count = 2) {
  return createFixture({
    files: {
      ".oxlintrc.json": "{}",
      "node_modules/oxlint/package.json": JSON.stringify({ name: "oxlint", type: "module" }),
      "node_modules/oxlint/bin/oxlint": [
        'import assert from "node:assert/strict";',
        'import { readFileSync } from "node:fs";',
        'import { join } from "node:path";',
        "const args = process.argv.slice(2);",
        "const root = args.at(-1);",
        'assert.deepEqual(args.slice(0,-1),["--config",join(process.cwd(),".oxlintrc.json"),"--format","json","--quiet","--disable-nested-config"]);',
        'const filename=join(root,"src/edge.ts");',
        'assert.equal(readFileSync(filename,"utf8"),"export const a = 1;");',
        `console.log(JSON.stringify({number_of_files:${count}, diagnostics: [{filename, code:"demo/import", severity:"error",help:"Use a port here."}]}));`,
        "process.exitCode = 1;",
      ].join("\n"),
    },
  });
}

await describe("lint configuration tests", async () => {
  await it("verifies the file, diagnostic code, help and exact number of occurrences", () => {
    using app = linter();
    const options = { root: app.root, files };
    verifyLint({ ...options, errors: [expected] });
    for (const errors of [
      [{ ...expected, file: "src/other.ts" }],
      [{ ...expected, code: "other" }],
      [{ ...expected, help: "Unrelated" }],
      [expected, expected],
    ]) {
      assert.throws(() => verifyLint({ ...options, errors }), /Expected/);
    }
    assert.throws(() => verifyLint({ ...options, errors: [] }), /Expected exit 0/);
  });

  await it("fails when a file was ignored or the fixture is empty", () => {
    using app = linter(1);
    assert.throws(() => verifyLint({ root: app.root, files, errors: [expected] }), /skipped/);
    assert.throws(() => verifyLint({ files: {}, errors: [] }), /fixture/);
    assert.throws(() => verifyLint({ files: { "../input.ts": "" }, errors: [] }), /relative/);
  });
});
