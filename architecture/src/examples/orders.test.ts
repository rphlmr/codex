import { testRule } from "../definitions/testing.public.ts";
import { orders } from "./orders.ts";

// This example isolates the definition. Pass your project as shown in AUTHORING.md to test registration.
testRule(orders, {
  id: "orders/no-direct-disk",
  valid: [
    { "src/orders/storage.ts": 'import { readFileSync } from "node:fs";' },
    { "src/orders/load.ts": 'import type { readFileSync } from "node:fs";' },
  ],
  invalid: [
    {
      files: { "src/orders/load.ts": 'import { readFileSync as read } from "node:fs";' },
      at: [{ file: "src/orders/load.ts", line: 1 }],
    },
  ],
});
