import { defineProject } from "../definitions/project.public.ts";
import { testProject, testRule } from "../definitions/testing.public.ts";
import { features } from "./features.ts";

testRule(features, {
  id: "orders/no-requests",
  valid: [{ "src/orders/adapters/load.ts": 'fetch("/orders");' }],
  invalid: [
    {
      files: { "src/orders/domain/find.ts": 'fetch("/orders");' },
      at: [{ file: "src/orders/domain/find.ts", line: 1 }],
    },
  ],
});

testRule(features, {
  id: "orders/no-kiosk-devices",
  valid: [
    { "src/orders/screen.ts": 'window.addEventListener("focus", refresh);' },
    {
      "src/orders/screen.ts": "function print(devices: Devices) { devices.kioskPrinter.print(); }",
    },
  ],
  invalid: [
    {
      files: { "src/orders/screen.ts": "window.kioskPrinter.print();" },
      at: [{ file: "src/orders/screen.ts", line: 1 }],
    },
    {
      files: { "src/orders/screen.ts": "const { kioskScanner } = globalThis;" },
      at: [{ file: "src/orders/screen.ts", line: 1 }],
    },
  ],
});

testRule(features, {
  id: "orders/private-adapters",
  valid: [{ "src/orders/adapters/load.ts": "export const load = () => [];" }],
  invalid: [
    {
      files: { "src/orders/adapters/load.public.ts": "export const load = () => [];" },
      at: [{ file: "src/orders/adapters/load.public.ts", line: 1 }],
    },
  ],
});

const declaration = {
  "src/orders/create.public.ts":
    'import { defineOperation } from "operations";\nexport const create = defineOperation();',
};

testRule(features, {
  id: "orders/registration",
  valid: [{ ...declaration, "src/registry.ts": 'import "./orders/create.public.js";' }],
  invalid: [
    {
      files: {
        ...declaration,
        "src/registry.ts": 'import type { create } from "./orders/create.public.js";',
      },
      at: [{ file: "src/orders/create.public.ts", line: 1 }],
    },
  ],
});

// An entry creates an owner even if the project forbids that entry.
const implementation = {
  "src/orders/open.ts": 'import "./adapters/load.js";',
  "src/orders/adapters/load.ts": "export const load = () => [];",
};

testProject(defineProject({ rules: [features] }), {
  name: "adding an entry changes who owns the adapter",
  valid: [implementation],
  invalid: [
    {
      files: {
        ...implementation,
        "src/orders/adapters/api.public.ts": "export const name = 'orders';",
      },
      at: [
        {
          file: "src/orders/adapters/api.public.ts",
          line: 1,
          code: "private_entry",
          ruleId: "orders/private-adapters",
        },
        { file: "src/orders/open.ts", line: 1, code: "private_import" },
      ],
    },
  ],
});
