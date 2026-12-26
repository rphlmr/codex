import { defineRules } from "../definitions/rules.public.ts";
import { files, matches } from "../definitions/selectors.public.ts";

export const features = defineRules({
  "orders/no-requests": {
    kind: "forbid-global",
    from: files({ under: "src/orders/domain" }),
    names: ["fetch"],
    message: "Pass an order repository to the domain.",
  },
  "orders/no-kiosk-devices": {
    kind: "forbid-global",
    from: files({ under: "src/orders" }),
    names: matches(/^kiosk(?:Printer|Scanner)$/),
    message: "Pass a device adapter to the order screen.",
  },
  "orders/private-adapters": {
    kind: "keep-private",
    from: files({ under: "src/orders/adapters" }),
    message: "Expose an operation and keep its adapter internal.",
  },
  "orders/registration": {
    kind: "require-registration",
    from: files({ under: "src/orders" }),
    target: "operations",
    members: ["defineOperation"],
    registry: "src/registry.ts",
    message: "Load order operations from the central registry.",
  },
});
