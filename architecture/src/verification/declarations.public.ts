import { readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { z } from "zod";

import {
  DirectoriesSchema,
  FileListSchema,
  PackageNameSchema,
  SegmentSchema,
  SourceFileSchema,
} from "../definitions/contract.ts";
import { parseDefinition } from "../engine/config/validation.public.ts";
import { readDeclarations } from "../engine/project/declarations.public.ts";
import { localFile, RootSchema } from "./fixtures.ts";

const EntrySchema = z.strictObject({
  under: DirectoriesSchema,
  marker: SegmentSchema.pipe(SourceFileSchema),
});
const OptionsSchema = z.strictObject({
  root: RootSchema,
  entries: z.union([FileListSchema, EntrySchema]),
  allowPackages: z.array(PackageNameSchema).readonly().default([]),
});

type Options = z.input<typeof OptionsSchema>;

function discover(root: string, group: z.output<typeof EntrySchema>) {
  const entries: string[] = [];

  function search(folder: string) {
    for (const item of readdirSync(join(root, folder), { withFileTypes: true })) {
      const file = `${folder}/${item.name}`;

      if (item.isDirectory() && item.name !== "node_modules" && item.name !== ".git") {
        search(file);
      } else if (item.isFile() && item.name === group.marker) {
        entries.push(file);
      }
    }
  }

  for (const folder of typeof group.under === "string" ? [group.under] : group.under) {
    localFile(root, folder);
    search(folder);
  }

  if (!entries.length) {
    throw new Error(`No declaration entries matched ${group.marker}.`);
  }

  return [...new Set(entries)].toSorted();
}

export interface DeclarationLeak {
  readonly entry: string;
  readonly route: readonly string[];
  readonly specifier: string;
}

/** Follow only declarations reachable from the selected entries. Return one route per leaking site. */
export function inspectDeclarations(input: Options): DeclarationLeak[] {
  const options = parseDefinition(OptionsSchema, input);
  const root = realpathSync(options.root);
  const entries = "marker" in options.entries ? discover(root, options.entries) : options.entries;

  for (const file of entries) {
    localFile(root, file);
  }

  const graph = readDeclarations(root, entries);
  for (const file of graph.keys()) {
    localFile(root, file);
  }
  const leaks: DeclarationLeak[] = [];

  for (const entry of entries) {
    const paths = new Map<string, string[]>([[entry, [entry]]]);

    for (const [file, route] of paths) {
      const edges = graph.get(file);

      if (!edges) {
        throw new Error(`No declaration was emitted for ${file}.`);
      }

      for (const [specifier, target] of edges) {
        if (target) {
          if (!paths.has(target)) {
            paths.set(target, [...route, target]);
          }
        } else if (
          !options.allowPackages.some(
            (name) => specifier === name || specifier.startsWith(`${name}/`),
          )
        ) {
          leaks.push({ entry, route, specifier });
        }
      }
    }
  }

  return leaks;
}

/** Register a portability test. The normal source scan never emits declarations. */
export function testDeclarations(options: Options) {
  void test("public declarations expose only approved dependencies", () => {
    const leaks = inspectDeclarations(options);

    if (leaks.length) {
      throw new Error(
        leaks.map(({ route, specifier }) => [...route, specifier].join(" → ")).join("\n"),
      );
    }
  });
}
