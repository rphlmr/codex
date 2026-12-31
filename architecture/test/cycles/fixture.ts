import type { Arc } from "../../src/engine/cycles/contract.ts";
import type { Phase } from "../../src/engine/model/contract.ts";

export const relayLayout = { featuresIn: { only: ["src/features"] } };

/** A type cycle through an unowned module that also exports an unrelated symbol. */
export function makeRelays() {
  return {
    "src/features/notes/use.ts": 'import type { Sound } from "../../../shared/media.js";',
    "src/features/notes/contract.ts": "export interface Note {}",
    "src/features/sound/contract.ts": "export interface Sound {}",
    "src/features/sound/list.ts": 'import type { Note } from "../notes/contract.js";',
    "src/features/video/contract.ts": "export interface Film {}",
    "shared/media.ts": [
      'export type { Sound } from "../src/features/sound/contract.js";',
      'export type { Film } from "../src/features/video/contract.js";',
    ].join("\n"),
  };
}

/** Build one edge with its source location for cycle diagnostics. */
export function makeEdge({ start, end, phase }: { start: string; end: string; phase: Phase }): Arc {
  return {
    start,
    end,
    phase,
    origin: end,
    dependency: {
      file: start,
      target: end,
      specifier: end,
      phase,
      line: 1,
      column: 1,
      resolution: "source",
      selections: [],
    },
  };
}

export const vertices = ["a", "b", "c"];

/** Compute transitive closure independently of the component traversal. */
export function getReachability(edges: Arc[]) {
  const paths = new Set(edges.map((edge) => edge.start + edge.end));

  for (const middle of vertices) {
    for (const a of vertices) {
      for (const b of vertices) {
        if (paths.has(a + middle) && paths.has(middle + b)) {
          paths.add(a + b);
        }
      }
    }
  }

  return new Set(
    vertices
      .map((a) => vertices.filter((b) => paths.has(a + b) && paths.has(b + a)).join(""))
      .filter(Boolean),
  );
}
