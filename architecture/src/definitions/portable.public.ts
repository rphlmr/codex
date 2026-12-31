import { z } from "zod";

import { parseDefinition } from "../engine/config/validation.public.ts";
import { FileListSchema, PackageNameSchema } from "./contract.ts";
import { files, imports } from "./selectors.public.ts";

const ModuleSchema = z.strictObject({
  files: FileListSchema,
  dependencies: z.array(PackageNameSchema).default([]).readonly(),
});

/** One list for a closed source set and its isolated consumer. Only exact dependency names are allowed. */
export function definePortableModule(input: z.input<typeof ModuleSchema>) {
  const { files: sources, dependencies } = parseDefinition(ModuleSchema, input);

  return Object.freeze({
    files: sources,
    dependencies,
    imports: Object.freeze({
      from: files({ only: sources }),
      target: imports({
        except: [
          { hasTarget: true, targetPath: { only: sources } },
          ...dependencies.map((specifier) => ({ specifier, resolution: "external" as const })),
        ],
      }),
    }),
  });
}

export type PortableModule = ReturnType<typeof definePortableModule>;
