import { z } from "zod";

import type { Architecture } from "../engine/config/contract.ts";
import type { RootDefinitions } from "./ownership.public.ts";
import { isSynchronous, parseDefinition } from "../engine/config/validation.public.ts";
import { isEntry, isPublicModule } from "../engine/ownership/contract.ts";
import { ProjectPathSchema, assertRecord, underDirectory } from "./contract.ts";
import { prepareOwnership } from "./ownership.public.ts";

const PathsSchema = z.array(ProjectPathSchema).min(1).readonly();
const ExtensionSchema = z.strictObject({
  extend: z.union(
    [
      z.strictObject({ featuresIn: PathsSchema, wireServicesIn: PathsSchema.exactOptional() }),
      z.strictObject({ featuresIn: PathsSchema.exactOptional(), wireServicesIn: PathsSchema }),
    ],
    {
      error:
        "Add at least one non-empty list of literal directories in featuresIn or wireServicesIn.",
    },
  ),
});

const LayoutSchema = z.strictObject({
  rootWorkspace: z.enum(["package", "container"]),
  production: z.union([z.literal("all"), PathsSchema], {
    error: 'Choose "all" or a non-empty list of production directories.',
  }),
  publicEntries: z.union(
    [
      z.enum(["standard", "public-only"]),
      z.custom<(file: string) => boolean>(
        isSynchronous,
        "Use a synchronous public entry selector.",
      ),
    ],
    { error: 'Choose "standard", "public-only" or a synchronous file selector.' },
  ),
  ownership: z.custom<RootDefinitions>(
    Array.isArray,
    "Declare ownership roots with by: feature, folder or layer.",
  ),
  composition: z.array(ProjectPathSchema).readonly(),
});

interface CustomLayout extends z.input<typeof LayoutSchema> {
  readonly extend?: never;
}

type Extension = z.input<typeof ExtensionSchema> & {
  readonly [K in keyof z.input<typeof LayoutSchema>]?: never;
};
export type Layout = CustomLayout | Extension;

interface Plan {
  readonly conventions: Pick<
    Architecture,
    "featuresIn" | "rootWorkspace" | "wireServicesIn" | "isPublicFile" | "isTool"
  >;
  readonly bind?: ReturnType<typeof prepareOwnership>["bind"];
}

/** A custom layout replaces all inferred roots. Adding to the starter is a separate, explicit choice. */
export function prepareLayout(layout: Layout | undefined): Plan {
  if (layout === undefined) {
    return { conventions: {} };
  }

  assertRecord(layout, "layout");

  if ("extend" in layout) {
    const { extend } = parseDefinition(ExtensionSchema, layout);
    return { conventions: extend };
  }

  const { rootWorkspace, production, publicEntries, ownership, composition } = parseDefinition(
    LayoutSchema,
    layout,
  );
  const { featuresIn, bind } = prepareOwnership(ownership);
  const inside = production === "all" ? null : underDirectory(production);
  const isPublicFile =
    publicEntries === "standard"
      ? isEntry
      : publicEntries === "public-only"
        ? isPublicModule
        : publicEntries;

  return {
    conventions: {
      rootWorkspace,
      featuresIn,
      isPublicFile,
      wireServicesIn: { only: composition },
      ...(inside ? { isTool: (file: string) => !inside(file) } : {}),
    },
    bind,
  };
}
