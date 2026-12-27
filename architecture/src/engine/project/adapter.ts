import type * as fileSystem from "node:fs";
import type * as ts from "typescript/ast";
import type { Checker } from "typescript/sync";
import { z } from "zod";

import type { Dependency, Evidence, Location, Phase, Selection } from "../model/contract.ts";
import type { SyntaxRequest } from "../rules/contract.ts";
import type { ProjectOptions, SourceEdit } from "./contract.ts";

const PatternsSchema = z.array(z.string());

/** Keep the rest of the manifest intact when presenting its runtime conditions to the compiler. */
export const ManifestSchema = z.looseObject({
  name: z.string().optional(),
  exports: z.json().optional(),
  imports: z.json().optional(),
  workspaces: z.union([PatternsSchema, z.object({ packages: PatternsSchema })]).optional(),
});

/** Only the composition entry chooses the filesystem and working directory. */
export interface ProjectServiceDependencies {
  /** Canonical folder of the running checker. An explicit inventory remains authoritative. */
  readonly checkerDirectory?: string;
  readonly fileSystem: Pick<
    typeof fileSystem,
    "existsSync" | "readFileSync" | "readdirSync" | "realpathSync" | "statSync"
  >;
}

/** Discovery accepts a complete source inventory or scans the root. */
export type ProjectInput = Pick<ProjectOptions, "files" | "scope" | "signal" | "rootWorkspace"> & {
  readonly root: string;
  readonly evidence?: Evidence;
  readonly edit?: SourceEdit;
};

/** A named package in the project, even when it has no public exports. */
export interface Workspace {
  readonly directory: string;
  readonly hasExports: boolean;
}

/** All compiler paths are absolute. Facts leaving the adapter use project-relative paths. */
export interface Project {
  readonly root: string;
  readonly files: readonly string[];
  readonly scope: readonly string[];
  readonly packages: ReadonlyMap<string, Workspace>;
  readonly workspaces: ReadonlySet<string>;
  readonly runtimeManifests: readonly (readonly [string, string])[];
  readonly getConfig: (file: string) => string | null;
  readonly getCanonicalPath: (file: string) => string;
  readonly isFile: (file: string) => boolean;
  readonly getOutput: (dependency: Dependency) => string | null;
}

/** The import and selected member behind a local name. */
export interface Origin {
  readonly dependency: Dependency;
  readonly member: Selection;
}

/** A literal import and the compiler conditions required at this use site. */
export interface ImportRequest {
  readonly literal: ts.StringLiteralLikeNode;
  readonly phase: Phase;
  readonly mode: "module" | "require";
}

/** A mixed import can use different type and runtime exports at the same site. */
export type ResolvePhase = (phase: Phase) => Pick<Dependency, "target" | "resolution">;

/** Resolve each import against the configuration of its own file. */
export interface ModuleInput {
  readonly file: string;
  readonly source: ts.SourceFile;
  readonly checker: Checker;
  readonly syntax: SyntaxRequest | undefined;
  readonly resolve: (requests: readonly ImportRequest[]) => readonly ResolvePhase[];
}

/** Syntax information belonging to one file. Discard it after collecting facts. */
export interface ExportsInput {
  readonly source: ts.SourceFile;
  readonly bindings: ReadonlyMap<string, Origin>;
  readonly edges: ReadonlyMap<ts.Node, Dependency>;
  readonly locate: (node: ts.Node) => Location;
}
