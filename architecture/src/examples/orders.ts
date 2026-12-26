import { defineRules } from "../definitions/rules.public.ts";
import { files } from "../definitions/selectors.public.ts";

export const orders = defineRules({
  "orders/no-direct-disk": {
    kind: "forbid-import",
    from: files({ under: "src/orders", except: ["src/orders/storage.ts"] }),
    target: "node:fs",
    phase: "runtime",
    members: ["readFileSync"],
    message: "Read order files through storage.ts.",
  },
});
