import type { Arc, Loop } from "./contract.ts";

type Graph = ReadonlyMap<string, readonly Arc[]>;

function createIndex(edges: readonly Arc[]) {
  const outgoing = new Map<string, Arc[]>();
  const incoming = new Map<string, string[]>();

  for (const edge of edges) {
    const next = outgoing.get(edge.start) ?? [];
    const previous = incoming.get(edge.end) ?? [];
    next.push(edge);
    previous.push(edge.start);
    outgoing.set(edge.start, next);
    incoming.set(edge.end, previous);
  }

  return { outgoing, incoming };
}

// Use explicit iterators so a generated chain of modules cannot overflow the JS stack.
function getFinishOrder(graph: Graph) {
  const finished: string[] = [];
  const seen = new Set<string>();

  function open(vertex: string) {
    seen.add(vertex);

    return { vertex, edges: (graph.get(vertex) ?? []).values() };
  }

  for (const vertex of graph.keys()) {
    if (seen.has(vertex)) {
      continue;
    }

    const stack = [open(vertex)];

    while (stack.length) {
      const current = stack.at(-1);

      if (!current) {
        break;
      }

      const next = current.edges.next();

      if (next.done) {
        finished.push(current.vertex);
        stack.pop();
      } else if (!seen.has(next.value.end)) {
        stack.push(open(next.value.end));
      }
    }
  }

  return finished.toReversed();
}

function findComponents(edges: readonly Arc[]) {
  const { outgoing, incoming } = createIndex(edges);
  const assigned = new Set<string>();
  const components: { members: Set<string>; internal: Arc[] }[] = [];

  for (const seed of getFinishOrder(outgoing)) {
    if (assigned.has(seed)) {
      continue;
    }

    const members = new Set([seed]);
    assigned.add(seed);

    for (const vertex of members) {
      for (const previous of incoming.get(vertex) ?? []) {
        if (!assigned.has(previous)) {
          members.add(previous);
          assigned.add(previous);
        }
      }
    }

    const internal = [...members].flatMap(
      (key) => outgoing.get(key)?.filter((edge) => members.has(edge.end)) ?? [],
    );

    if (internal.length > 0) {
      components.push({ members, internal });
    }
  }

  return components;
}

function componentKey(members: ReadonlySet<string>) {
  return JSON.stringify([...members].toSorted());
}

/** Retain all cyclic edges even when one runtime witness explains a mixed component. */
export function findCycles(edges: readonly Arc[]) {
  const hasTypes = edges.some((edge) => edge.phase === "type");
  const live = findComponents(hasTypes ? edges.filter((edge) => edge.phase === "runtime") : edges);
  const components = hasTypes ? findComponents(edges) : live;
  const loops: Loop[] = live.map((component) => ({ ...component, phase: "runtime" }));

  if (hasTypes) {
    const runtimeGroups = new Set(live.map((component) => componentKey(component.members)));

    for (const component of components) {
      if (!runtimeGroups.has(componentKey(component.members))) {
        loops.push({ ...component, phase: "type" });
      }
    }
  }

  return { loops, components };
}

/** Find a shortest path back from the chosen import. Component order alone is not a path. */
export function closeLoop(witness: Arc, internal: readonly Arc[]): string[] {
  const { outgoing } = createIndex(internal);
  const nextHop = new Map<string, string>();
  const frontier = new Set([witness.end]);

  for (const current of frontier) {
    if (current === witness.start) {
      break;
    }

    for (const destination of outgoing.get(current) ?? []) {
      if (!frontier.has(destination.end)) {
        nextHop.set(destination.end, current);
        frontier.add(destination.end);
      }
    }
  }

  const reverse = [witness.start];
  let vertex = witness.start;

  while (vertex !== witness.end) {
    const previous = nextHop.get(vertex);

    if (previous === undefined) {
      throw new Error(`Missing return path from ${witness.end} to ${witness.start}.`);
    }

    reverse.push(previous);
    vertex = previous;
  }

  return [witness.start, ...reverse.toReversed()];
}
