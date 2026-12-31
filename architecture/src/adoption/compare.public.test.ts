import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeProject } from "../../test/project/fixture.ts";
import { defineProject } from "../definitions/project.public.ts";
import { defineRules } from "../definitions/rules.public.ts";
import { compareBaseline, formatBaseline, parseBaseline } from "./compare.public.ts";

const orders = "src/orders/list.ts";
const item = "src/catalog/item.ts";
const contract = "src/catalog/contract.ts";
const privateImport = 'import "../catalog/item.js";';
const project = defineProject({});

await describe("reviewed architecture debt", async () => {
  await it("should match moved findings without relying on locations, wording or entry order", () => {
    using app = makeProject({
      [orders]: `${privateImport}\nimport "./missing.js";`,
      [item]: "export const item = 1;",
    });
    const first = project.discover({ root: app.root });
    const text = formatBaseline(first.baseline);
    const parsed = parseBaseline(text);
    assert.equal(parsed.entries.length, 2);
    assert.doesNotMatch(text, /"line"|"column"|"message"|export const/);
    assert.equal(formatBaseline({ ...parsed, entries: parsed.entries.toReversed() }), text);

    app.write(orders, `\n// unrelated\nimport "./missing.js";\n${privateImport}`);
    const current = project.discover({ root: app.root });
    assert.equal(formatBaseline(current.baseline), text);
    assert.deepEqual(compareBaseline({ current, baseline: parsed }), {
      status: "clean",
      known: 2,
      added: [],
      retired: [],
      unapproved: [],
    });

    app.write(orders, `${privateImport}\n${privateImport}`);
    const replaced = project.discover({ root: app.root });
    const change = compareBaseline({ current: replaced, baseline: parsed });
    assert.equal(change.status, "regression");
    assert.equal(change.known, 1);
    assert.equal(change.added[0]?.line, 2);
    assert.equal(change.added[0]?.entry.code, "private_import");
    assert.equal(change.retired[0]?.code, "unresolved_import");
    assert.equal(change.added[0]?.issue?.target, item);

    const edited = compareBaseline({
      current: replaced,
      baseline: replaced.baseline,
      base: parsed,
    });
    assert.equal(edited.status, "regression");
    assert.deepEqual(
      edited.unapproved,
      change.added.map(({ entry }) => entry),
    );
  });

  await it("should require retiring fixed debt and reject its return even when the previous file is restored", () => {
    using app = makeProject({
      [orders]: privateImport,
      [item]: "export {};",
      [contract]: "export {};",
    });
    const old = project.discover({ root: app.root });
    app.write(orders, 'import "../catalog/contract.js";');
    const current = project.discover({ root: app.root });
    const { baseline } = current;
    assert.equal(baseline.entries.length, 0);
    assert.equal(compareBaseline({ current, baseline: old.baseline }).status, "stale");
    assert.equal(compareBaseline({ current, baseline, base: old.baseline }).status, "clean");
    assert.equal(compareBaseline({ current: old, baseline }).added.length, 1);
    assert.equal(
      compareBaseline({ current: old, baseline: old.baseline, base: baseline }).unapproved.length,
      1,
    );
  });

  await it("should keep the rule, active restricted members, phase and underlying boundary", () => {
    const rules = defineRules("forbid-import", {
      "orders/no-storage": {
        target: item,
        members: ["load", "deleteItem"],
        message: "Use the catalog.",
      },
    });
    const policy = defineProject({ rules: [rules] });
    using app = makeProject({
      [orders]: 'import { load } from "../catalog/item.js";',
      [item]: "export const load = 1, deleteItem = 2, format = 3;",
    });
    const { baseline } = policy.discover({ root: app.root });
    const compare = (source: string) => {
      app.write(orders, source);
      return compareBaseline({ current: policy.discover({ root: app.root }), baseline });
    };

    assert.equal(
      compare('import { format, load as read } from "../catalog/item.js";').status,
      "clean",
    );
    const result = compare('import { deleteItem } from "../catalog/item.js";');
    assert.equal(result.status, "regression");
    assert.deepEqual(result.added[0]?.entry, {
      code: "restricted_import",
      file: orders,
      target: item,
      ruleId: "orders/no-storage",
      dependency: {
        specifier: "../catalog/item.js",
        phase: "runtime",
        members: [["deleteItem", "runtime"]],
      },
      boundary: "private_import",
      remedy: "use_contract",
    });
    assert.equal(compare('import type { load } from "../catalog/item.js";').status, "regression");
  });

  await it("should track independent member rules on one import without duplicating strict diagnostics", () => {
    const policy = defineProject({
      rules: [
        defineRules("forbid-import", {
          "orders/read": {
            target: "node:fs",
            members: ["readFileSync"],
            message: "Use the reader.",
          },
          "orders/write": {
            target: "node:fs",
            members: ["writeFileSync"],
            message: "Use the writer.",
          },
          "orders/both": {
            target: "node:fs",
            members: ["readFileSync", "writeFileSync"],
            message: "Use storage.",
          },
        }),
      ],
    });
    using app = makeProject({ [orders]: 'import { readFileSync } from "node:fs";' });
    const { baseline } = policy.discover({ root: app.root });
    app.write(orders, 'import { writeFileSync, readFileSync } from "node:fs";');
    const current = policy.discover({ root: app.root });
    assert.equal(current.report.issues.length, 1);
    assert.match(current.report.issues[0]?.message ?? "", /reader/);
    const change = compareBaseline({ current, baseline });
    assert.equal(change.status, "regression");
    assert.equal(change.known, 1);
    assert.deepEqual(
      change.added.map(({ entry }) => "ruleId" in entry && entry.ruleId),
      ["orders/write"],
    );
    assert.match(change.added[0]?.issue?.message ?? "", /writer/);
  });

  await it("should track local additions beside a forwarded binding", () => {
    const source = 'import { value } from "./item.js"; const local = 1;';
    using app = makeProject({
      [item]: "export const value = 2;",
      [contract]: `${source} export { value };`,
    });
    const { baseline } = project.discover({ root: app.root });
    app.write(contract, `${source} export { local as label, value };`);
    const current = project.discover({ root: app.root });
    const change = compareBaseline({ current, baseline });
    assert.equal(change.status, "regression");
    assert.equal(change.known, 1);
    assert.deepEqual(
      change.added.map(({ binding }) => binding),
      ["label"],
    );
    assert.equal(change.retired.length, 0);
    assert.equal(
      compareBaseline({ current, baseline: parseBaseline(formatBaseline(current.baseline)) })
        .status,
      "clean",
    );
  });

  await it("should retire only the forward when a mixed list becomes local", () => {
    const source = 'import { value } from "./item.js"; const local = 1; type Size = number;';
    using app = makeProject({
      [item]: "export const value = 2;",
      [contract]: `${source} export { value, local, type Size };`,
    });
    const mixed = project.discover({ root: app.root });
    assert.deepEqual(
      mixed.report.issues.map(({ code }) => code),
      ["public_forward"],
    );
    app.write(contract, `${source} export { type Size, local };`);
    const local = project.discover({ root: app.root });
    const result = compareBaseline({ current: local, baseline: mixed.baseline });
    assert.equal(result.status, "stale");
    assert.equal(result.known, 2);
    assert.deepEqual(
      result.retired.map(({ code }) => code),
      ["public_forward"],
    );
    const restored = compareBaseline({ current: mixed, baseline: local.baseline });
    assert.deepEqual(
      restored.added.map(({ binding }) => binding),
      ["value"],
    );
    assert.equal(restored.known, 2);
  });

  await it("should retire a forbidden member without accepting its return or another alias of the same member", () => {
    const policy = defineProject({
      rules: [
        defineRules("forbid-import", {
          "orders/no-io": {
            target: "node:fs",
            members: ["readFileSync", "writeFileSync"],
            message: "Use the adapter.",
          },
        }),
      ],
    });
    using app = makeProject({ [orders]: 'import { readFileSync, writeFileSync } from "node:fs";' });
    const first = policy.discover({ root: app.root });

    assert.equal(first.report.issues.length, 1);
    assert.equal(first.baseline.entries.length, 2);
    app.write(orders, 'import { readFileSync as load } from "node:fs";');
    const current = policy.discover({ root: app.root });
    const reduced = compareBaseline({ current, baseline: first.baseline });
    assert.equal(reduced.status, "stale");
    assert.equal(reduced.retired.length, 1);
    assert.equal(compareBaseline({ current: first, baseline: current.baseline }).added.length, 1);
    app.write(orders, 'import { readFileSync as load, readFileSync as get } from "node:fs";');
    const duplicate = policy.discover({ root: app.root });
    assert.equal(
      compareBaseline({ current: duplicate, baseline: current.baseline }).added.length,
      1,
    );
  });

  await it("should distinguish syntax subjects without persisting the text", () => {
    const policy = defineProject({
      coding: { noLintDisable: true, maxParameters: 2 },
      rules: [
        defineRules("forbid-global", {
          "orders/no-console": {
            names: ["console.warn", "console.log"],
            message: "Use the logger.",
          },
        }),
      ],
    });
    const source = [
      "// eslint-disable-next-line no-console",
      'console.warn("internal note");',
      "function save(a, b, c) {}",
      "void import(orderModule);",
    ].join("\n");
    using app = makeProject({ [orders]: source });
    const { baseline } = policy.discover({ root: app.root });
    assert.equal(baseline.entries.length, 4);
    assert.doesNotMatch(
      formatBaseline(baseline),
      /internal note|console.warn|orderModule|eslint-disable|save/,
    );

    app.write(orders, `\n${source.replace("internal note", "different note")}`);
    assert.equal(
      compareBaseline({ current: policy.discover({ root: app.root }), baseline }).status,
      "clean",
    );
    app.write(
      orders,
      source
        .replace("warn", "log")
        .replace("orderModule", "otherModule")
        .replace("no-console", "no-alert")
        .replace("save", "send"),
    );
    const result = compareBaseline({ current: policy.discover({ root: app.root }), baseline });
    assert.deepEqual(
      result.added.map(({ entry }) => entry.code),
      ["lint_disable", "restricted_global", "max_parameters", "dynamic_import"],
    );
    assert.equal(result.retired.length, 4);
  });

  await it("should reject invalid input even if it would otherwise approve an empty graph", () => {
    const valid = { code: "private_import", file: orders, target: item };
    for (const invalid of [
      "broken",
      "null",
      "[]",
      "{}",
      '{"version":2,"entries":[]}',
      JSON.stringify({ version: 1, entries: [valid], extra: true }),
      JSON.stringify({ version: 1, entries: [{ ...valid, line: 42 }] }),
      JSON.stringify({ version: 1, entries: [{ ...valid, code: "ignored" }] }),
      JSON.stringify({ version: 1, entries: [{ ...valid, code: "file_cycle" }] }),
    ]) {
      assert.throws(() => parseBaseline(invalid), /baseline/);
    }
  });
});
