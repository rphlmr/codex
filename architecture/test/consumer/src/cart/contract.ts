import type { Catalog } from "../catalog/contract.ts";

/** The cart needs a price lookup and leaves storage to the caller. */
export interface SubtotalInput {
  readonly catalog: Catalog;
  readonly sku: string;
  readonly quantity: number;
  readonly signal: AbortSignal;
}
