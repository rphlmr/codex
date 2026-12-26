import { z } from "zod";

import type { ImportContext } from "../engine/model/contract.ts";
import { parseDefinition } from "../engine/config/validation.public.ts";
import { EndpointSchema, matchesFile } from "./contract.ts";

const PermissionsSchema = z
  .array(
    z.strictObject({
      from: EndpointSchema,
      to: EndpointSchema,
      resolution: z.enum(["source", "package_export"]).exactOptional(),
    }),
  )
  .readonly();

/**
 * Approve specific startup edges. Both endpoints must match a resolved file.
 * Package, test, cycle and project rules still apply. Use exact paths when possible.
 */
export function defineWiring(input: z.input<typeof PermissionsSchema>) {
  const edges = parseDefinition(PermissionsSchema, input);

  return ({ from, to, dependency }: ImportContext) =>
    to !== null &&
    edges.some(
      (edge) =>
        matchesFile(edge.from, from) &&
        matchesFile(edge.to, to) &&
        (!edge.resolution || dependency.resolution === edge.resolution),
    );
}
