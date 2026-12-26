import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Issue, Report } from "../engine/model/contract.ts";
import { makeImport, makeSource } from "../../test/definitions/fixture.ts";
import { createMessageFormatter, defineMessages } from "./messages.public.ts";

const to = makeSource({ file: "src/catalog/store.ts", owner: "src/catalog" });
const { from, dependency } = makeImport({ to, dependency: { specifier: "../catalog/store.js" } });
const report: Report = {
  selected: [from.file],
  sources: [from, to],
  dependencies: [dependency],
  issues: [],
  reviews: [],
};
const issue: Issue = {
  file: from.file,
  line: 1,
  column: 1,
  code: "private_import",
  target: to.file,
  remedy: "use_contract",
  message: "Original advice.",
};

describe("display messages", () => {
  it("uses the complete report for incoming imports and retains the original when no direct import is available", () => {
    const messages = defineMessages({
      private_import: ({ from, to, direct }) =>
        direct ? `${from?.owner} needs ${to?.owner} via ${direct.specifier}` : undefined,
    });
    const format = createMessageFormatter(report, messages);

    assert.equal(format(issue), "src/cart needs src/catalog via ../catalog/store.js");
    assert.equal(format({ ...issue, column: 8 }), issue.message);
    assert.equal(format({ ...issue, target: "another.ts" }), issue.message);
    assert.equal(
      createMessageFormatter(
        { ...report, dependencies: [dependency, { ...dependency, phase: "type" }] },
        messages,
      )(issue),
      issue.message,
    );
  });

  it("keeps an indirect cycle hop and protects raw evidence from a callback modifying its input", () => {
    const cycle: Issue = {
      ...issue,
      code: "owner_cycle",
      phase: "type",
      route: ["one", "two", "one"],
      target: "src/other/store.ts",
    };
    const before = structuredClone({ report, cycle });
    const format = createMessageFormatter(report, {
      owner_cycle: ({ issue, from, dependency, direct }) => {
        assert.equal(direct, undefined);
        assert.equal(dependency?.target, to.file);
        Object.assign(from ?? {}, { owner: "different" });
        Object.assign(dependency ?? {}, { specifier: "different" });
        Object.assign(issue, { message: "different" });
        return issue.route.join(" / ");
      },
    });

    assert.equal(format(cycle), "one / two / one");
    assert.deepEqual({ report, cycle }, before);
  });

  it("keeps static and unhandled messages separate and rejects invalid output", () => {
    assert.equal(createMessageFormatter(report, { private_import: "Use a port." })(issue), "Use a port.");
    assert.equal(createMessageFormatter(report, { test_import: "Use a factory." })(issue), issue.message);
    for (const invalid of [
      null,
      [],
      { typo: "Ignored" },
      { private_import: " " },
      { private_import: async () => "Wait" },
    ]) {
      assert.throws(() => defineMessages(invalid as never));
    }
    for (const value of ["", 1, null, Promise.reject(new Error("Rejected"))]) {
      assert.throws(
        () => createMessageFormatter(report, { private_import: () => value as never })(issue),
        /private_import/,
      );
    }
  });
});
