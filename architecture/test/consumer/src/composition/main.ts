import { getSubtotalCents } from "../cart/total.public.ts";
import { createCatalogService } from "../catalog/service.ts";

const catalog = createCatalogService({
  readPriceCents: async (sku, signal) => {
    signal.throwIfAborted();

    return sku === "pen" ? 125 : null;
  },
});

const subtotal = await getSubtotalCents({
  catalog,
  sku: "pen",
  quantity: 2,
  signal: new AbortController().signal,
});

console.log(subtotal);
