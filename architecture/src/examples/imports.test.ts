import { defineProject } from "../definitions/project.public.ts";
import { defineRules } from "../definitions/rules.public.ts";
import { files, imports, pathsUnder } from "../definitions/selectors.public.ts";
import { testRule } from "../definitions/testing.public.ts";

const adapters = pathsUnder("src/orders", ["store.ts", "archive.ts"]);
const orders = defineRules("forbid-import", {
  "orders/no-storage": {
    from: files({ under: "src/orders", except: adapters }),
    target: imports({
      anyOf: [{ builtin: true }, { packages: ["@shop/database"] }],
      except: [{ specifier: "node:path" }],
    }),
    phase: "runtime",
    message: "Read order data through store.ts or archive.ts.",
  },
  "orders/use-public-api": {
    from: files({ under: "src/orders" }),
    target: imports({ owner: "different", to: files({ role: "internal" }) }),
    message: "Import the other feature's public operation.",
  },
});
const project = defineProject({ rules: [orders] });

testRule(orders, {
  project,
  id: "orders/no-storage",
  valid: [
    { "src/orders/store.ts": 'import "@shop/database/client";' },
    { "src/orders/list.ts": 'import "node:path";' },
    { "src/orders/list.ts": 'import "@shop/database-types";' },
  ],
  invalid: [
    {
      files: { "src/orders/list.ts": 'import "@shop/database/client";' },
      at: [{ file: "src/orders/list.ts", line: 1 }],
    },
    {
      files: { "src/orders/list.ts": 'import "node:fs/promises";' },
      at: [{ file: "src/orders/list.ts", line: 1 }],
    },
  ],
});

testRule(orders, {
  project,
  id: "orders/use-public-api",
  valid: [
    { "src/orders/read.ts": 'import "./store.js";', "src/orders/store.ts": "" },
    { "src/orders/read.ts": 'import "../cart/read.public.js";', "src/cart/read.public.ts": "" },
  ],
  invalid: [
    {
      files: { "src/orders/read.ts": 'import "../cart/store.js";', "src/cart/store.ts": "" },
      at: [{ file: "src/orders/read.ts", line: 1, boundary: "private_import" }],
    },
  ],
});
