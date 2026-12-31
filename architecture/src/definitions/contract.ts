import { types } from "node:util";
import { z } from "zod";

import type { ImportContext, Source } from "../engine/model/contract.ts";
import {
  handleInvalidPromise,
  isRecord,
  isSynchronous,
} from "../engine/config/validation.public.ts";
import { getRole, isEntry, isSource } from "../engine/ownership/contract.ts";

/** Test targets participate in resolution but cannot establish production markers or layers. */
export function implementationFiles(files: readonly string[]) {
  return new Set(files.filter((file) => getRole(file, isEntry) !== "test"));
}

/** Resolution facts shared by selectors and project layout tests. */
export const ResolutionSchema = z.enum([
  "source",
  "package_export",
  "external",
  "missing",
  "outside",
  "undeclared",
  "asset",
]);

/** Match production sources and test targets by their project-relative path. */
export type FileSelector = (source: Source) => boolean;

/** Match a dependency after resolving its target. Unresolved imports have no destination source. */
export type ImportSelector = (context: ImportContext) => boolean;

/** Find the technical layer of a source when its owner uses a layered layout. */
export type LayerSelector = (source: Source | null) => string | undefined;

/** Match sources in one or more technical layers of the current ownership policy. */
export type InLayer = (names: string | readonly string[]) => FileSelector;

/** Literal paths retain brackets and other route syntax. No glob expansion takes place. */
export const ProjectPathSchema = z
  .string()
  .min(1)
  .refine(
    (value) =>
      value === value.trim() &&
      !/^[A-Za-z]:|[\\*?\0\r\n]/.test(value) &&
      value.split("/").every((part) => part && part !== "." && part !== ".."),
    "Use a literal project-relative path with forward slashes.",
  );

export const SourceFileSchema = ProjectPathSchema.refine(
  isSource,
  "Include the exact source file extension.",
);

export const SegmentSchema = ProjectPathSchema.refine(
  (value) => !value.includes("/"),
  "Use a single path segment.",
);

export const DirectoriesSchema = z.union([
  ProjectPathSchema,
  z.array(ProjectPathSchema).min(1).readonly(),
]);
export const FileListSchema = z.array(SourceFileSchema).min(1).readonly();
/** Bare local package names used when constructing an isolated consumer. */
export const PackageNameSchema = z
  .string()
  .regex(
    /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/i,
    "Use a package name without a subpath.",
  )
  .refine(
    (value) => !value.toLowerCase().split("/").includes("node_modules"),
    "Use a package name.",
  );
export const FileSelectorSchema = z.custom<FileSelector>(
  isSynchronous,
  "Use a synchronous file selector.",
);
export const EndpointSchema = z.union([SourceFileSchema, FileSelectorSchema]);

/** Check the nested result before a truthy value can grant an exception. */
export function requireBoolean(result: unknown, label: string) {
  if (typeof result !== "boolean") {
    handleInvalidPromise(result);
    throw new Error(`A ${label} selector must return a boolean.`);
  }

  return result;
}

export function matchesFile(match: string | FileSelector, source: Source) {
  return typeof match === "string" ? source.file === match : requireBoolean(match(source), "file");
}

/** A literal directory must end at a path separator, including when it contains route syntax. */
export function underDirectory(input: string | readonly string[]) {
  const prefixes = (typeof input === "string" ? [input] : input).map((dir) => `${dir}/`);

  return (file: string) => prefixes.some((prefix) => file.startsWith(prefix));
}

/** Reject implicit empty policies and options that a destructuring default would otherwise discard. */
export function assertRecord(input: unknown, name: string) {
  if (!isRecord(input)) {
    handleInvalidPromise(input);
    throw new Error(`Expected a plain object for ${name}.`);
  }

  const problems: string[] = [];

  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    const path = `${name}.${String(key)}`;

    if (typeof key !== "string" || !descriptor?.enumerable || !("value" in descriptor)) {
      problems.push(`Use an enumerable string key with a data value for ${path}.`);
    }

    if (
      descriptor &&
      "value" in descriptor &&
      (descriptor.value === undefined || types.isPromise(descriptor.value))
    ) {
      handleInvalidPromise(descriptor.value);
      problems.push(`Specify a synchronous value for ${path} or omit it.`);
    }
  }

  if (problems.length) {
    throw new Error(problems.join("\n"));
  }
}
