import type { Dependency, Phase } from "../model/contract.ts";

/** Each projected edge retains the original statement for actionable cycle reports. */
export interface Arc {
  readonly start: string;
  readonly end: string;
  readonly phase: Phase;
  readonly dependency: Dependency;
  readonly origin: string;
  readonly via?: readonly string[];
}

/** A maximal mutually reachable set and its internal edges. */
export interface Loop {
  readonly phase: Phase;
  readonly members: ReadonlySet<string>;
  readonly internal: readonly Arc[];
}
