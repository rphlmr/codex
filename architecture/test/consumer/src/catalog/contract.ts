/** Prices stay in integer cents throughout the cart. */
export interface Catalog {
  readonly getPriceCents: (sku: string, signal: AbortSignal) => Promise<number>;
}

/** Storage is supplied once at the composition root. */
export interface CatalogServiceDependencies {
  readonly readPriceCents: (sku: string, signal: AbortSignal) => Promise<number | null>;
}
