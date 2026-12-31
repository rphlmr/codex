import type { Architecture } from "../config/contract.ts";

/** A single in-memory change to an existing source. Only the test runner supplies one. */
export interface SourceEdit {
  readonly file: string;
  readonly apply: (source: string) => string;
}

/** An explicit file list replaces discovery. Scope limits diagnostics, never the graph. */
export type ProjectOptions = Architecture & {
  /** Defaults to the current working directory. */
  readonly root?: string;
  /** Supply the full source inventory, including tests and fixtures. */
  readonly files?: readonly string[];
  /** Report findings affecting these project-relative paths. An empty scope selects everything. */
  readonly scope?: readonly string[];
  readonly signal?: AbortSignal;
};
