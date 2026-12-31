import type {
  Conventions,
  ImportContext,
  Location,
  ModuleConventions,
  ModuleFacts,
  Phase,
  Source,
} from "../model/contract.ts";

type SourceFilter = (source: Source) => boolean;

/** Anonymous checks in a native policy do not need an id. */
interface Identified {
  readonly ruleId?: string;
}

/** Match resolved files, external packages or a combination of importer and target. */
interface ImportMatch extends Identified {
  readonly from?: SourceFilter;
  readonly target: string | ((context: ImportContext) => boolean);
  /** Match the original exported name, even if the importer renames it. */
  readonly members?: readonly string[];
}

/** The first matching import rule explains why this dependency is forbidden. */
export interface ImportRule extends ImportMatch {
  /** With members, match the phase of each member. Otherwise match the whole import. */
  readonly phase?: Phase;
  readonly message: string | ((context: ImportContext) => string);
}

/** Require a runtime import of each matching declaration file in a central registry. */
export interface RegistryRule extends ImportMatch {
  readonly registry: string;
  /** Skip a deliberately optional registry only when its implementation is absent from the complete graph. */
  readonly when?: "registry-exists";
  readonly message?: string;
}

/** Global names are relative to the runtime host, for example "fetch" or "navigator.sendBeacon". */
export interface GlobalRule extends Identified {
  readonly from?: SourceFilter;
  /** Use a list for exact paths or a predicate for a family of top-level names. */
  readonly names: readonly string[] | ((name: string) => boolean);
  readonly message?: string | ((name: string) => string);
}

/** Restrict which folders can declare public entries. */
export interface PrivateEntryRule extends Identified {
  readonly from: SourceFilter;
  readonly message: string;
}

/** Optional rules run alongside the core ownership and cycle checks. */
export interface Rules {
  readonly kebabCase?: boolean | "strict" | SourceFilter;
  readonly noLintDisable?: boolean;
  /** Set false to disable a preset limit. Zero permits no positional parameters. */
  readonly maxParameters?: number | false;
  /** Include function types in these interfaces in the non-blocking review list. */
  readonly reviewInterface?: (name: string) => boolean;
  /** Computed marker names that identify objects requiring explicit, lower camel case members. */
  readonly explicitMembers?: readonly string[];
  readonly privateEntries?: readonly PrivateEntryRule[];
  readonly globals?: readonly GlobalRule[];
  readonly imports?: readonly ImportRule[];
  readonly registries?: readonly RegistryRule[];
}

/** One policy for both syntax collection and analysis. File-specific settings never partition the graph. */
export interface Policy extends Omit<Conventions, "restrict"> {
  readonly moduleChecks: ModuleConventions;
  readonly rulesFor: (file: string) => Rules | undefined;
  readonly registries: Rules["registries"];
  readonly restrictions: readonly NonNullable<Conventions["restrict"]>[];
}

/** Only collect syntax that the selected checks can consume. */
export interface SyntaxRequest {
  readonly globalKey: ((key: string) => boolean) | null;
  readonly markers: readonly string[];
  readonly maxParameters: number | undefined;
  readonly comments: boolean;
}

/** Compiler-independent facts about a signature with positional arguments. */
export interface Signature extends Location {
  readonly name: string;
  readonly count: number;
  readonly interfaceName: string | null;
  readonly context: "callback" | "decorated" | "descriptor" | "annotated" | "local";
  readonly options: {
    readonly constructorName: string;
    readonly module: string | null;
    readonly argument: number;
    readonly property: string;
  } | null;
}

/** No compiler nodes, source text or symbol tables survive the scan. */
export interface SyntaxFacts {
  readonly globals: readonly (Location & { readonly name: string })[];
  readonly comments: readonly Location[];
  readonly signatures: readonly Signature[];
  readonly fields: readonly (Location & { readonly name: string | null })[];
}

/** The default graph carries no extra syntax facts. */
export interface CheckedModule extends ModuleFacts {
  readonly syntax?: SyntaxFacts;
}
