import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Arc } from "./contract.ts";
import { getReachability, makeEdge, vertices } from "../../../test/cycles/fixture.ts";
import { closeLoop, findCycles } from "./components.ts";

await describe("strongly connected components", async () => {
  await it("should handle deep acyclic imports without recursive graph traversal", () => {
    const arcs = Array.from({ length: 20_000 }, (_, i) =>
      makeEdge({ start: String(i), end: String(i + 1), phase: "runtime" }),
    );

    assert.deepEqual(findCycles(arcs).loops, []);
  });

  await it("should retain parallel type and runtime edges when a single witness suffices", () => {
    const forward = makeEdge({ start: "a", end: "b", phase: "runtime" });
    const back = makeEdge({ start: "b", end: "a", phase: "runtime" });
    const type = makeEdge({ start: "b", end: "a", phase: "type" });
    const mixed = findCycles([forward, back, type]);
    const reduced = findCycles([forward, type]);

    assert.deepEqual(
      mixed.loops.map((loop) => loop.phase),
      ["runtime"],
    );
    assert.deepEqual(
      reduced.loops.map((loop) => loop.phase),
      ["type"],
    );
    assert.equal(mixed.components[0]?.internal.length, 3);
    assert.deepEqual(reduced.components[0]?.internal, [forward, type]);
  });

  await it("should agree with transitive closure on every three-vertex graph with runtime and type edges", () => {
    const pairs = vertices.flatMap((start) => vertices.map((end) => ({ start, end })));

    for (let mask = 0; mask < 3 ** pairs.length; mask++) {
      const edges: Arc[] = [];

      for (const [index, pair] of pairs.entries()) {
        const choice = Math.floor(mask / 3 ** index) % 3;

        if (choice) {
          edges.push(makeEdge({ ...pair, phase: choice === 1 ? "runtime" : "type" }));
        }
      }

      const runtime = getReachability(edges.filter((edge) => edge.phase === "runtime"));
      const both = getReachability(edges);
      const { loops, components } = findCycles(edges);
      const cyclic = edges.filter(({ start, end }) =>
        [...both].some((id) => id.includes(start) && id.includes(end)),
      );
      const actualArcs = components.flatMap((component) => component.internal);
      assert.deepEqual(new Set(actualArcs), new Set(cyclic), `cyclic imports in graph ${mask}`);
      assert.equal(actualArcs.length, cyclic.length);
      const expected = [...runtime].map((id) => `runtime/${id}`);

      for (const id of both) {
        if (!runtime.has(id)) {
          expected.push(`type/${id}`);
        }
      }

      const actual = loops.map((loop) => `${loop.phase}/${[...loop.members].toSorted().join("")}`);
      assert.deepEqual(actual.toSorted(), expected.toSorted(), `graph ${mask}`);

      for (const loop of loops) {
        const witness = loop.internal.find((edge) => edge.phase === loop.phase);
        assert.ok(witness);
        const path = closeLoop(witness, loop.internal);
        assert.equal(path[0], path.at(-1));

        for (const [index, current] of path.slice(1).entries()) {
          assert.ok(loop.internal.some((arc) => arc.start === path[index] && arc.end === current));
        }
      }
    }
  });
});
