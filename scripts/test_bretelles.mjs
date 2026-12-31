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
  write("src/features/catalog/price.public.ts", "export function unitPrice() { return 1200; }");
  write(
    "src/features/orders/contract.ts",
    'import { unitPrice } from "../catalog/price.public.ts"; export const price = unitPrice();',
  );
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
  const refusal = () => {
    const output = check(1);
    assert.doesNotMatch(output, /\n2400\s*$/u);
    const { issues } = JSON.parse(output);
    assert.equal(issues.length, 1, output);
    return issues[0];
  };
  assert.match(check(0), /\n2400\s*$/u);
  write(
    "src/cli/quote.ts",
    'import { price } from "../features/orders/contract.ts"; console.log(price * 2);',
  );
  assert.equal(refusal().code, "private_import");
  write("src/cli/quote.ts", caller);

  // The return edge is type-only and touches different files, so there is no file cycle.
  const label = "src/features/catalog/label.public.ts";
  write(
    label,
    [
      'import type { quote } from "../orders/quote.public.ts";',
      "export function label(amount: ReturnType<typeof quote>) { return String(amount); }",
    ].join("\n"),
  );
  const cycle = refusal();
  assert.equal(cycle.code, "owner_cycle");
  assert.equal(cycle.phase, "type");

  write(
    label,
    [
      'import type { AnyActorRef } from "xstate";',
      "export function label(actor: AnyActorRef) { return actor.id; }",
    ].join("\n"),
  );
  assert.equal(refusal().ruleId, "workflow/api");
  write(label, "export function label(amount: number) { return String(amount); }");

  write("src/renderer/view.ts", 'import { useEffect as later } from "react";');
  assert.equal(refusal().ruleId, "react/no-product-effects");
  write("src/renderer/view.ts", 'import { useSyncExternalStore } from "react";');
  assert.match(check(0), /\n2400\s*$/u);
});
