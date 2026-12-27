import { z } from "zod";

import type { ImportContext, Source } from "../engine/model/contract.ts";
import type { FileSelector, ImportSelector } from "./contract.ts";
import { isRecord, parseDefinition } from "../engine/config/validation.public.ts";
import {
  DirectoriesSchema,
  FileListSchema,
  FileSelectorSchema,
  ProjectPathSchema,
  SegmentSchema,
  SourceFileSchema,
  assertRecord,
  matchesFile,
  underDirectory,
} from "./contract.ts";
import { ImportFilterSchema, compileImportFilter } from "./import-filter.ts";

const NamesSchema = z
  .union([SegmentSchema, z.array(SegmentSchema).min(1).readonly()])
  .transform((value) => (typeof value === "string" ? [value] : value));

const ExceptionSchema = z.union(
  [
    SourceFileSchema,
    FileSelectorSchema,
    z.strictObject({ under: DirectoriesSchema }),
    z.strictObject({ basename: NamesSchema }),
    z.strictObject({ endsWith: NamesSchema }),
  ],
  {
    error(issue) {
      if (!isRecord(issue.input)) {
        return "Use a source file, a synchronous selector, or one of under, basename and endsWith.";
      }

      const fields = Object.keys(issue.input);
      const invalid = fields.find((key) => !["under", "basename", "endsWith"].includes(key));

      if (invalid) {
        return `Unknown file exception "${invalid}". Choose under, basename or endsWith.`;
      }

      return "Choose one exception with under (directories), basename (a name) or endsWith (a suffix).";
    },
  },
);

const ScopeSchema = z
  .strictObject({
    under: DirectoriesSchema.exactOptional(),
    only: FileListSchema.exactOptional(),
    role: z.enum(["entry", "internal", "test", "support"]).exactOptional(),
    composition: ProjectPathSchema.exactOptional(),
    segment: SegmentSchema.exactOptional(),
    basename: NamesSchema.exactOptional(),
    endsWith: NamesSchema.exactOptional(),
    except: z.array(ExceptionSchema).min(1).readonly().exactOptional(),
  })
  .refine((scope) => Object.keys(scope).length > 0, "Select a set of files.");

/** An explicit unrestricted endpoint, for example when only the destination limits a startup edge. */
export function anyFile(_source: Source) {
  return true;
}

/** Match names or file paths with a stable regular expression across repeated scans. */
export function matches(pattern: RegExp) {
  const value = parseDefinition(z.instanceof(RegExp), pattern);

  if (value.global || value.sticky) {
    throw new Error("Use a regular expression without the stateful g and y flags.");
  }

  const expression = new RegExp(value.source, value.flags);

  return (text: string) => expression.test(text);
}

function exception(item: z.output<typeof ExceptionSchema>): FileSelector {
  if (typeof item === "string" || typeof item === "function") {
    return (source) => matchesFile(item, source);
  }

  return files(item);
}

/** Join exact relative filenames to one directory. Extensions stay explicit. */
export function pathsUnder(directory: string, names: readonly string[]) {
  const parent = parseDefinition(ProjectPathSchema, directory);

  return parseDefinition(FileListSchema, names).map((name) => `${parent}/${name}`);
}

/** Give related project paths stable names. Paths and file extensions remain literal. */
export function definePaths<
  const Root extends string,
  const Paths extends Readonly<Record<string, string>>,
>(directory: Root, paths: Paths): { readonly [Name in keyof Paths]: `${Root}/${Paths[Name]}` };
export function definePaths(directory: string, paths: Readonly<Record<string, string>>) {
  const parent = parseDefinition(ProjectPathSchema, directory);
  assertRecord(paths, "paths");
  const entries = Object.entries(paths);
  if (!entries.length) {
    throw new Error("Provide at least one named path.");
  }

  const named = entries.map(([name, path]) => {
    if (!name || name.trim() !== name) {
      throw new Error("Provide a path name without leading or trailing whitespace.");
    }

    return [name, `${parent}/${parseDefinition(ProjectPathSchema, path)}`] as const;
  });

  return Object.freeze(Object.fromEntries(named));
}

/**
 * Match all supplied conditions on the source. An exception affects this rule only.
 * @example files({ under: "src/cart", except: ["src/cart/storage.ts"] })
 */
export function files(input: z.input<typeof ScopeSchema>): FileSelector {
  const {
    under,
    only,
    role,
    except = [],
    composition,
    segment,
    basename,
    endsWith,
  } = parseDefinition(ScopeSchema, input);
  const inside = under && underDirectory(under);
  const exact = only && new Set(only);
  const exclusions = except.map(exception);

  return function matchesScope(source: Source) {
    const { file } = source;

    return (
      (!inside || inside(file)) &&
      (!exact || exact.has(file)) &&
      (!role || source.role === role) &&
      (!composition || source.composition === composition) &&
      (!segment || file.split("/").includes(segment)) &&
      (!basename || basename.includes(file.slice(file.lastIndexOf("/") + 1))) &&
      (!endsWith || endsWith.some((suffix) => file.endsWith(suffix))) &&
      !exclusions.some((exclude) => exclude(source))
    );
  };
}

/**
 * Select dependencies by their written specifier, resolved destination or graph relationships.
 * Supplied fields must all match. One matching exception removes only this rule.
 * @example imports({ packages: ["mailer"], except: [{ from: "src/notify.ts", phase: "type" }] })
 */
export function imports(input: z.input<typeof ImportFilterSchema>): ImportSelector {
  return compileImportFilter(parseDefinition(ImportFilterSchema, input));
}

/**
 * Match a resolved source file or the original public specifier, even if resolution failed.
 * @example moduleRef("src/orders/read.public.ts", "@shop/orders/read")
 */
export function moduleRef(resolvedFile: string, publicName: string) {
  parseDefinition(SourceFileSchema, resolvedFile);
  parseDefinition(ProjectPathSchema, publicName);

  return ({ dependency }: ImportContext) =>
    dependency.target === resolvedFile || dependency.specifier === publicName;
}

/** Use the resolved target when available, falling back to the original specifier. */
export function getTarget({ dependency }: ImportContext) {
  return dependency.target ?? dependency.specifier;
}
