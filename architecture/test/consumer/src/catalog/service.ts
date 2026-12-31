import type { Catalog, CatalogServiceDependencies } from "./contract.ts";

/** Resolve a price or reject the request for an unknown product. */
export function createCatalogService({ readPriceCents }: CatalogServiceDependencies) {
  /** Look up one product with the caller's cancellation signal. */
  async function getPriceCents(sku: string, signal: AbortSignal) {
    const price = await readPriceCents(sku, signal);

    if (price === null) {
      throw new Error(`No price for product "${sku}".`);
    }

    return price;
  }

  return { getPriceCents } satisfies Catalog;
}
