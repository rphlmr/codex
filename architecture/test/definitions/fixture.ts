import type { Dependency, ImportContext, Source } from "../../src/engine/model/contract.ts";

export function makeSource(changes: Partial<Source> = {}): Source {
  return {
    file: "src/cart/item.ts",
    owner: "src/cart",
    workspace: "",
    role: "internal",
    composition: null,
    usage: "production",
    ...changes,
  };
}

/** Keep a path without a destination source to model omitted files. */
export function makeImport(
  options: {
    readonly from?: Source;
    readonly to?: Source | null;
    readonly dependency?: Partial<Dependency>;
  } = {},
): ImportContext {
  const { from = makeSource(), to = null, dependency } = options;

  return {
    from,
    to,
    dependency: {
      file: from.file,
      line: 1,
      column: 1,
      phase: "runtime",
      selections: [],
      specifier: "shipping",
      resolution: to ? "source" : "external",
      target: to?.file ?? null,
      ...dependency,
    },
  };
}
