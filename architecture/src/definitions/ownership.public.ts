import { posix as path } from "node:path";
import { z } from "zod";

import type { Source } from "../engine/model/contract.ts";
import type { FileSelector } from "./contract.ts";
import { parseDefinition } from "../engine/config/validation.public.ts";
import { getRole, isEntry, isSource } from "../engine/ownership/contract.ts";
import {
  DirectoriesSchema,
  ProjectPathSchema,
  SegmentSchema,
  SourceFileSchema,
  underDirectory,
} from "./contract.ts";

const NamesSchema = z.array(SegmentSchema).min(1).readonly();
const LayerNamesSchema = z.union([SegmentSchema, NamesSchema]);
const MarkerSchema = z.strictObject({
  under: DirectoriesSchema,
  marker: SegmentSchema.pipe(SourceFileSchema).refine(
    (name) => getRole(name, isEntry) !== "test",
    "Use an implementation file as an owner marker.",
  ),
});

/**
 * Select every source of an owner with a given marker, or the marker itself.
 * The marker must exist at the owner's root in the full implementation inventory.
 */
export function markedOwners(
  implementations: ReadonlySet<string>,
  input: z.input<typeof MarkerSchema>,
) {
  const { under, marker } = parseDefinition(MarkerSchema, input);
  const inside = underDirectory(under);

  function files({ file, owner }: Source) {
    return owner !== null && inside(file) && implementations.has(`${owner}/${marker}`);
  }

  return {
    files,
    marker: (source: Source) => files(source) && source.file === `${source.owner}/${marker}`,
  };
}

export type MarkedOwners = ReturnType<typeof markedOwners>;

const FeatureSchema = z.strictObject({
  under: ProjectPathSchema,
  by: z.literal("feature"),
});
const FolderSchema = z.strictObject({
  under: ProjectPathSchema,
  by: z.literal("folder"),
  groups: z.array(ProjectPathSchema).min(1).readonly().exactOptional(),
  stopAt: NamesSchema.exactOptional(),
});
const LayerSchema = z.strictObject({
  under: ProjectPathSchema,
  by: z.literal("layer"),
  layers: NamesSchema,
  standalone: NamesSchema.exactOptional(),
});
const DefinitionsSchema = z
  .array(z.discriminatedUnion("by", [FeatureSchema, FolderSchema, LayerSchema]))
  .readonly();

type Feature = z.input<typeof FeatureSchema>;
type Folder = z.input<typeof FolderSchema>;
type Layer = z.input<typeof LayerSchema>;

/** A widened declaration must still belong to one strategy. */
type Root =
  | (Feature & { groups?: never; stopAt?: never; layers?: never; standalone?: never })
  | (Folder & { layers?: never; standalone?: never })
  | (Layer & { groups?: never; stopAt?: never });
export type Ownership = readonly Root[];
export type RootDefinitions = z.input<typeof DefinitionsSchema>;
export type InLayer = ReturnType<typeof defineOwnership>["inLayer"];

function createFolders({ under, groups = [], stopAt = [] }: z.output<typeof FolderSchema>) {
  const containers = new Set(groups);

  for (const group of groups) {
    const parent = path.dirname(group);

    if (parent !== "." && !containers.has(parent)) {
      throw new Error(`Add the parent folder "${parent}" to groups under "${under}".`);
    }

    if (group.split("/").some((part) => stopAt.includes(part))) {
      throw new Error(`Group "${group}" under "${under}" is unreachable. Check stopAt.`);
    }
  }

  function owner(file: string) {
    let group = "";
    const parts = file
      .slice(under.length + 1)
      .split("/")
      .slice(0, -1);

    for (const part of parts) {
      if (stopAt.includes(part)) {
        break;
      }

      group = path.join(group, part);

      if (!containers.has(group)) {
        break;
      }
    }

    return path.join(under, group);
  }

  return { under, owner, layer: () => undefined };
}

/** A layer belongs to its parent. The full inventory locates adjacent files even for scoped checks. */
function createLayers(
  { under, layers, standalone = [] }: z.output<typeof LayerSchema>,
  implementations: ReadonlySet<string>,
) {
  const owners = new Set<string>();
  const containers = new Set([under]);

  function locate(file: string) {
    const parts = file
      .slice(under.length + 1)
      .split("/")
      .slice(0, -1);
    const first = parts[0];

    if (first && standalone.includes(first)) {
      return { owner: path.join(under, first), layer: undefined };
    }

    const index = parts.findIndex((part) => layers.includes(part));

    return index < 0
      ? null
      : { owner: path.join(under, ...parts.slice(0, index)), layer: parts[index] };
  }

  for (const file of implementations) {
    const match = locate(file);

    if (!match?.layer) {
      continue;
    }

    owners.add(match.owner);

    for (
      let dir = path.dirname(match.owner);
      dir.startsWith(`${under}/`);
      dir = path.dirname(dir)
    ) {
      containers.add(dir);
    }
  }

  function owner(file: string) {
    const match = locate(file);

    if (match) {
      return match.owner;
    }

    const folder = path.dirname(file);
    let family: string | undefined;

    for (let dir = folder; dir === under || dir.startsWith(`${under}/`); dir = path.dirname(dir)) {
      if (owners.has(dir)) {
        return dir;
      }

      if (!family && containers.has(dir)) {
        family = dir;
      }
    }

    const parent = family ?? under;

    return path.join(parent, path.relative(parent, folder).split("/")[0] ?? "");
  }

  return { under, owner, layer: (file: string) => locate(file)?.layer };
}

/** Validate every root before discovery. Only layer ownership depends on the files in a checkout. */
export function prepareOwnership(input: RootDefinitions) {
  const rules = parseDefinition(DefinitionsSchema, input);
  const ordered = rules.toSorted((a, b) => b.under.length - a.under.length);
  const roots = new Set<string>();
  const features: string[] = [];
  const layers = new Set<string>();

  const strategies = ordered.map((rule) => {
    const { under } = rule;
    if (roots.has(under)) {
      throw new Error(`Duplicate ownership definition for "${under}".`);
    }

    roots.add(under);
    switch (rule.by) {
      case "feature":
        features.push(under);
        // The engine has already applied the project's public entries and workspace limits.
        return { under, bind: () => ({ owner: () => undefined, layer: () => undefined }) };
      case "folder": {
        const strategy = createFolders(rule);
        return { under, bind: () => strategy };
      }
      case "layer":
        for (const layer of rule.layers) {
          layers.add(layer);
        }
        return { under, bind: (files: ReadonlySet<string>) => createLayers(rule, files) };
    }
  });

  function bind(implementations: ReadonlySet<string>) {
    const filesByRoot = new Map(ordered.map(({ under }) => [under, new Set<string>()]));
    const winner = (file: string) => ordered.find(({ under }) => file.startsWith(`${under}/`));

    for (const file of implementations) {
      const rule = winner(file);
      if (rule?.by === "layer" && isSource(file) && getRole(file, isEntry) !== "test") {
        filesByRoot.get(rule.under)?.add(file);
      }
    }

    const policies = new Map(
      strategies.map(({ under, bind: bindRoot }) => [
        under,
        bindRoot(filesByRoot.get(under) ?? new Set()),
      ]),
    );

    function policyFor(file: string) {
      const root = winner(file);
      return root && policies.get(root.under);
    }

    function layerOf(source: Source | null) {
      return source ? policyFor(source.file)?.layer(source.file) : undefined;
    }

    function inLayer(layersToMatch: string | readonly string[]): FileSelector {
      const names = parseDefinition(LayerNamesSchema, layersToMatch);
      const selected = new Set(typeof names === "string" ? [names] : names);
      for (const name of selected) {
        if (!layers.has(name)) {
          throw new Error(`Unknown ownership layer "${name}". Declare it in layers first.`);
        }
      }

      return (source) => selected.has(layerOf(source) ?? "");
    }

    return {
      owner: (file: string, inferred: string | null) => policyFor(file)?.owner(file) ?? inferred,
      layerOf,
      inLayer,
    };
  }

  return { featuresIn: { only: features }, bind };
}

/** Lower-level adapter for a native policy. In project.ts, declare layout.ownership instead. */
export function defineOwnership(implementations: ReadonlySet<string>, input: Ownership) {
  const { featuresIn, bind } = prepareOwnership(input);
  return { featuresIn, ...bind(implementations) };
}
