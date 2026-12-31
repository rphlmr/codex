import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

test("the first-feature guide protects a working caller in a standalone project", () => {
  const guide = readFileSync(new URL("../guides/greenfield.md", import.meta.url), "utf8");
  const pin = /^npm install --save-dev --save-exact (bretelles@\d+\.\d+\.\d+)$/mu.exec(guide);
  assert.ok(pin, "Pin the published package in the first-feature guide.");
  assert.match(guide, /^npx --no-install bretelles init --headless$/mu);
  using project = mkdtempDisposableSync(join(tmpdir(), "first-feature-"));
  const write = (file, content) => {
    const target = join(project.path, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  const npm = (expected, ...args) => {
    const result = spawnSync("npm", args, {
      cwd: project.path,
      encoding: "utf8",
      env: { ...process.env, NODE_PATH: undefined, NODE_TEST_CONTEXT: undefined },
      timeout: 120_000,
    });
    const output = result.stdout + result.stderr;
    assert.equal(result.status, expected, result.error?.message ?? output);
    return output;
  };

  write(
    "package.json",
    JSON.stringify({
      private: true,
      type: "module",
      scripts: { check: "bretelles check --json && node src/cli/quote.ts" },
    }),
  );
  npm(
    0,
    "install",
    "--save-dev",
    "--save-exact",
    pin[1],
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
  );
  npm(0, "exec", "--no", "--", "bretelles", "init", "--headless", "--react");
  const policies = JSON.parse(npm(0, "exec", "--no", "--", "bretelles", "presets", "--json"));
  for (const name of [
    "headlessFeatures",
    "workflows",
    "react",
    "hosts",
    "electronIpc",
    "operationRegistry",
    "layers",
    "portableModule",
  ]) {
    assert.ok(
      policies.some((preset) => preset.name === name),
      name,
    );
  }
  write("src/features/orders/contract.ts", "export const price = 1200;");
  write(
    "src/features/orders/quote.public.ts",
    [
      'import { price } from "./contract.ts";',
      "export function quote(quantity: number) { return quantity * price; }",
    ].join("\n"),
  );
  const caller = [
    'import { quote } from "../features/orders/quote.public.ts";',
    "console.log(quote(2));",
  ].join("\n");
  write("src/cli/quote.ts", caller);
  const check = (status) => npm(status, "run", "--silent", "check");
  assert.match(check(0), /\n2400\s*$/u);
  write(
    "src/cli/quote.ts",
    'import { price } from "../features/orders/contract.ts"; console.log(price * 2);',
  );
  const rejected = check(1);
  assert.equal(JSON.parse(rejected).issues[0].code, "private_import");
  assert.doesNotMatch(rejected, /\n2400\s*$/u);
  write("src/cli/quote.ts", caller);
  write("src/renderer/view.ts", 'import { useEffect as later } from "react";');
  assert.equal(JSON.parse(check(1)).issues[0].ruleId, "react/no-product-effects");
  write("src/renderer/view.ts", 'import { useSyncExternalStore } from "react";');
  assert.match(check(0), /\n2400\s*$/u);
});
