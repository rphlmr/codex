import type { SubtotalInput } from "./contract.ts";

/** Compute the subtotal of a single cart line in cents. */
export async function getSubtotalCents({ catalog, sku, quantity, signal }: SubtotalInput) {
  const price = await catalog.getPriceCents(sku, signal);

  return price * quantity;
}
