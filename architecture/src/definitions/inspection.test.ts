import assert from "node:assert/strict";
import { it } from "node:test";

import type { Inspectable } from "./inspection.ts";
import { makeProject } from "../../test/project/fixture.ts";
import { inspectBoundRule, inspectInventory } from "./inspection.ts";
import { defineProject } from "./project.public.ts";

await it("requests extra evidence only for discovery and keeps comparison inputs identical", () => {
  using app = makeProject({
    "src/cart/item.ts": '// eslint-disable-next-line\nimport "../catalog/query.js";',
    "src/catalog/query.ts": "",
  });
  const policy = defineProject({});
  const calls: boolean[] = [];
  const project: Inspectable = {
    [inspectBoundRule](scan, request) {
      calls.push(request.evidence?.discovery !== undefined);
      return policy[inspectBoundRule](scan, request);
    },
  };
  const options = { root: app.root };
  const { decisions, ...current } = inspectInventory({ project, options, mode: "discover" });
  const baseline = inspectInventory({ project, options, mode: "baseline" });

  assert.deepEqual(calls, [true, false]);
  assert.equal(decisions.find((d) => d.topic === "lint")?.unchecked, 1);
  assert.deepEqual(baseline, { ...current, decisions: [] });
  assert.equal(current.baseline.entries.length, 1);
});
