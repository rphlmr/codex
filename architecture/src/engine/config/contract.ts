import type { Conventions, ImportContext, ModuleConventions } from "../model/contract.ts";
import type { Rules } from "../rules/contract.ts";

/** Reject extra keys carried by spreads while preserving completion on the actual fields. */
export type Checked<Shape, Keys extends string> = Shape &
  // Parameters<typeof helper> sees the full string constraint. Leave the original shape intact.
  (string extends Keys
    ? unknown
    : { readonly [K in Keys]?: K extends keyof Shape ? unknown : never });

/** Match the source of a check, including the importer of a changed file. Paths are relative to the project root. */
export interface RuleOverride {
  /** Match at least one project-relative glob, for example "src/cart/**". */
  readonly files: readonly string[];
  /** A match here skips only this override. It never removes files from the graph. */
  readonly excludeFiles?: readonly string[];
  /** Registry checks need the whole graph. Declare them on the config itself. */
  readonly rules: Omit<Rules, "registries"> & { readonly registries?: never };
}

/** One approved dependency between exact, resolved project-relative source files. */
export interface Wiring {
  readonly from: string;
  readonly to: string;
}

/** Use one source of truth for public type aliases, including in an older policy. */
export type ModuleOptions =
  | {
      /** Decide how to publish named bindings and review computed loads. Import boundaries always apply. */
      readonly conventions?: ModuleConventions;
      readonly publicTypeAliases?: never;
    }
  | {
      /** @deprecated Move this setting into conventions.publicTypeAliases. */
      readonly publicTypeAliases?: NonNullable<ModuleConventions["publicTypeAliases"]>;
      readonly conventions?: never;
    };

/** The local policy. The process running a scan supplies the project root, inventory and reporting scope. */
export type Architecture = Omit<Conventions, "allowWiring"> &
  ModuleOptions & {
    /** Apply imported policies in order. The last explicit layout or permission replaces the previous one. */
    readonly extends?: readonly Architecture[];
    /** Approve exact imports at startup. A predicate can also check members or workspaces. */
    readonly allowWiring?: readonly Wiring[] | ((context: ImportContext) => boolean);
    readonly rules?: Rules;
    /** Apply matching overrides in order, after all inherited and local defaults. */
    readonly overrides?: readonly RuleOverride[];
  };
