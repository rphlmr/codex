import { isBuiltin } from "node:module";
import { posix as path } from "node:path";
import { z } from "zod";

import type { ImportSelector } from "./contract.ts";
import { isSynchronous } from "../engine/config/validation.public.ts";
import {
  DirectoriesSchema,
  EndpointSchema,
  FileListSchema,
  ProjectPathSchema,
  ResolutionSchema,
  matchesFile,
  requireBoolean,
  underDirectory,
} from "./contract.ts";

const TextSchema = z
  .string()
  .min(1)
  .refine((value) => value === value.trim(), "Remove surrounding whitespace.");
const PathSchema = z
  .strictObject({
    under: DirectoriesSchema.exactOptional(),
    only: FileListSchema.exactOptional(),
    contains: TextSchema.exactOptional(),
  })
  .refine((filter) => Object.keys(filter).length > 0, "Select a target path.");

const ClauseSchema = z.strictObject({
  from: EndpointSchema.exactOptional(),
  to: EndpointSchema.exactOptional(),
  specifier: TextSchema.exactOptional(),
  specifierUnder: ProjectPathSchema.exactOptional(),
  packages: z.array(ProjectPathSchema).min(1).readonly().exactOptional(),
  builtin: z.literal(true).exactOptional(),
  relativeUnder: ProjectPathSchema.exactOptional(),
  targetPath: PathSchema.exactOptional(),
  hasTarget: z.boolean().exactOptional(),
  phase: z.enum(["runtime", "type"]).exactOptional(),
  resolution: ResolutionSchema.exactOptional(),
  owner: z.enum(["same", "different"]).exactOptional(),
  namedWorkspaces: z.enum(["same", "different"]).exactOptional(),
});

const TermSchema = z.union(
  [
    ClauseSchema.refine(
      (condition) => Object.keys(condition).length > 0,
      "Use a nonempty import condition.",
    ),
    z.custom<ImportSelector>(isSynchronous, "Use a synchronous import selector."),
  ],
  {
    error(issue) {
      if (typeof issue.input === "function") {
        return "Use a synchronous import selector.";
      }

      // Report the misspelt field inside an object, not just its array position.
      const field =
        issue.code === "invalid_union" && issue.errors[0]?.find((problem) => problem.path.length);

      return field
        ? `Invalid ${z.core.toDotPath(field.path)}. ${field.message}`
        : "Use an import condition or selector.";
    },
  },
);
const TermsSchema = z.array(TermSchema).min(1).readonly();

/** Nested alternatives use an already compiled selector so a clause stays flat and discoverable. */
export const ImportFilterSchema = ClauseSchema.extend({
  anyOf: TermsSchema.exactOptional(),
  except: TermsSchema.exactOptional(),
}).refine((input) => Object.keys(input).length > 0, "Select a set of imports.");

function targetPath({ only, under, contains }: z.output<typeof PathSchema>) {
  const inside = under && underDirectory(under);
  const exact = only && new Set(only);

  return (value: string) =>
    (!inside || inside(value)) &&
    (!exact || exact.has(value)) &&
    (!contains || value.includes(contains));
}

function relativeImport(directory: string): ImportSelector {
  const prefix = `${directory}/`;

  return ({ from, dependency }) => {
    if (!dependency.specifier.startsWith(".")) {
      return false;
    }

    const file = path.join(path.dirname(from.file), dependency.specifier);

    return file === directory || file.startsWith(prefix);
  };
}

function clause(filter: z.output<typeof ClauseSchema>): ImportSelector {
  const inPackage = filter.packages && underDirectory(filter.packages);
  const matchPath = filter.targetPath && targetPath(filter.targetPath);
  const relative = filter.relativeUnder && relativeImport(filter.relativeUnder);

  return (context) => {
    const { from, to, dependency } = context;
    const { target, specifier } = dependency;

    if (filter.from && !matchesFile(filter.from, from)) {
      return false;
    }

    if (filter.to && (!to || !matchesFile(filter.to, to))) {
      return false;
    }

    // Two unowned files do not share an owner. Crossing into or out of an owner is a change.
    if (filter.owner === "same" && (from.owner === null || from.owner !== to?.owner)) {
      return false;
    }

    if (filter.owner === "different" && (!to || from.owner === to.owner)) {
      return false;
    }

    // The empty workspace id represents the root, not a named workspace package.
    if (
      filter.namedWorkspaces &&
      (!from.workspace ||
        !to?.workspace ||
        (from.workspace === to.workspace) !== (filter.namedWorkspaces === "same"))
    ) {
      return false;
    }

    return (
      (!filter.phase || dependency.phase === filter.phase) &&
      (!filter.resolution || dependency.resolution === filter.resolution) &&
      (filter.hasTarget === undefined || (target !== null) === filter.hasTarget) &&
      (!filter.specifier || specifier === filter.specifier) &&
      (!filter.specifierUnder || specifier.startsWith(`${filter.specifierUnder}/`)) &&
      (!inPackage || inPackage(specifier) || filter.packages?.includes(specifier) === true) &&
      (!filter.builtin || isBuiltin(specifier)) &&
      (!matchPath || matchPath(target ?? specifier)) &&
      (!relative || relative(context))
    );
  };
}

function term(input: z.output<typeof TermSchema>): ImportSelector {
  return typeof input === "function"
    ? (context) => requireBoolean(input(context), "nested import")
    : clause(input);
}

export function compileImportFilter(input: z.output<typeof ImportFilterSchema>): ImportSelector {
  const matches = clause(input);
  const alternatives = input.anyOf?.map(term);
  const exceptions = input.except?.map(term);

  return (context) =>
    matches(context) &&
    (!alternatives || alternatives.some((match) => match(context))) &&
    !exceptions?.some((match) => match(context));
}
