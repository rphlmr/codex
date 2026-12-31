import type { Evidence, Issue, ProjectGraph } from "../model/contract.ts";
import type { Arc, Loop } from "./contract.ts";
import { closeLoop, findCycles } from "./components.ts";
import { projectOwners } from "./forwarding.ts";

function getFileEdges(modules: ProjectGraph["modules"]) {
  const edges: Arc[] = [];

  for (const [start, facts] of modules) {
    for (const dependency of facts.dependencies) {
      const end = dependency.target;

      if (end && modules.has(end)) {
        edges.push({ start, end, dependency, phase: dependency.phase, origin: end });
      }
    }
  }

  return edges;
}

interface Witness {
  readonly arc: Arc;
  readonly loop: Loop;
  readonly code: "owner_cycle" | "file_cycle";
}

function describeCycle({ arc, loop, code }: Witness): Issue {
  const { file, line, column } = arc.dependency;
  const route = closeLoop(arc, loop.internal);
  const level = code === "file_cycle" ? "File" : "Feature";
  const kind = loop.phase === "type" ? " including type imports" : "";
  const via = arc.via?.length ? ` through ${arc.via.join(" → ")}` : "";

  return {
    file,
    line,
    column,
    code,
    phase: loop.phase,
    route,
    target: arc.origin,
    message: `${level} cycle${kind} (${route.join(" → ")}). ${file} depends on ${arc.origin}${via}.`,
  };
}

/** Detect cycles at both levels, even if features import each other through unrelated files. */
export function checkCycles(input: ProjectGraph & { readonly evidence?: Evidence }): Issue[] {
  const { modules, sources, selected, evidence } = input;
  const issues: Issue[] = [];
  const reported = new Map<string, Set<string>>();
  const runtimeFiles = new Set<string>();

  function getOwners(files: Iterable<string>) {
    return new Set([...files].flatMap((file) => sources.get(file)?.owner ?? []));
  }

  function getLoops(edges: readonly Arc[], code: Witness["code"]) {
    const { loops, components } = findCycles(edges);

    if (evidence) {
      for (const component of components) {
        for (const { dependency, start, end, phase, origin, via } of component.internal) {
          const { file, line, column } = dependency;
          evidence.cycles.push({
            file,
            line,
            column,
            code,
            start,
            end,
            phase,
            target: origin,
            ...(via && { via }),
          });
        }
      }
    }

    return loops;
  }

  for (const loop of getLoops(getFileEdges(modules), "file_cycle")) {
    // Runtime components come first. A return path from a file outside them must cross a type edge.
    if (loop.phase === "runtime") {
      for (const file of loop.members) {
        runtimeFiles.add(file);
      }
    }

    if (![...loop.members].some((file) => selected.has(file))) {
      continue;
    }

    const candidates = loop.internal.filter((edge) => edge.phase === loop.phase);
    const arc =
      candidates.find((edge) => selected.has(edge.start)) ??
      loop.internal.find((edge) => selected.has(edge.start) && !runtimeFiles.has(edge.start)) ??
      candidates[0];

    if (!arc) {
      continue;
    }

    issues.push(describeCycle({ arc, loop, code: "file_cycle" }));
    const key = JSON.stringify([...getOwners(loop.members)].toSorted());
    const phases = reported.get(key) ?? new Set<string>();
    phases.add(loop.phase);
    reported.set(key, phases);
  }

  const projection = projectOwners(input);
  const relevant = getOwners(selected);
  issues.push(...projection.issues);

  for (const loop of getLoops(projection.arcs, "owner_cycle")) {
    const phases = reported.get(JSON.stringify([...loop.members].toSorted()));

    const touchesRelay = (edge: Arc) => edge.via?.some((relay) => selected.has(relay));
    const affected =
      [...loop.members].some((owner) => relevant.has(owner)) || loop.internal.some(touchesRelay);

    if (!affected || phases?.has("runtime") || phases?.has(loop.phase)) {
      continue;
    }

    const candidates = loop.internal.filter((edge) => edge.phase === loop.phase);
    const arc =
      candidates.find((edge) => selected.has(edge.dependency.file)) ??
      candidates.find(touchesRelay) ??
      candidates.find((edge) => relevant.has(edge.start)) ??
      candidates[0];

    if (arc) {
      issues.push(describeCycle({ arc, loop, code: "owner_cycle" }));
    }
  }

  return issues;
}
