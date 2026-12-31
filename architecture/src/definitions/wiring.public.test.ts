import { defineProject } from "./project.public.ts";
import { defineRules } from "./rules.public.ts";
import { files } from "./selectors.public.ts";
import { testProject } from "./testing.public.ts";
import { defineWiring } from "./wiring.public.ts";

const app = defineProject({
  layout: { extend: { wireServicesIn: ["app/start"], featuresIn: ["app/areas"] } },
  allowWiring: defineWiring([
    {
      from: files({ composition: "app/start", except: ["app/start/preview.ts"] }),
      to: files({ under: "app/areas/catalog/adapters" }),
      resolution: "source",
    },
    { from: "app/start/main.ts", to: "app/areas/catalog/data.ts", resolution: "package_export" },
    { from: "app/areas/cart/use.ts", to: "app/areas/catalog/data.ts" },
  ]),
  rules: [
    defineRules({
      "catalog/keep-batch-local": {
        kind: "forbid-import",
        from: files({ composition: "app/start" }),
        target: "app/areas/catalog/adapters/batch.ts",
        message: "Let the job own its batch adapter.",
      },
    }),
  ],
});

const catalog = {
  "app/areas/catalog/adapters/load.ts": "",
  "app/areas/catalog/adapters/batch.ts": "",
  "app/areas/catalog/adapters/load.test.ts": "",
  "app/areas/catalog/data.ts": "",
};
const useLoader = 'import "../areas/catalog/adapters/load.js";';

testProject(app, {
  name: "startup permissions require both endpoints and leave independent checks active",
  valid: [{ ...catalog, "app/start/main.ts": useLoader }],
  invalid: [
    {
      files: { ...catalog, "app/start/preview.ts": useLoader },
      at: [{ file: "app/start/preview.ts", line: 1, code: "private_import" }],
    },
    {
      files: { ...catalog, "app/start/main.ts": 'import "../areas/catalog/data.js";' },
      at: [{ file: "app/start/main.ts", line: 1, code: "private_import" }],
    },
    {
      files: { ...catalog, "app/areas/cart/use.ts": 'import "../catalog/data.js";' },
      at: [{ file: "app/areas/cart/use.ts", line: 1, code: "private_import" }],
    },
    {
      files: {
        ...catalog,
        "app/start/main.ts": 'import "../areas/catalog/adapters/load.test.js";',
      },
      at: [{ file: "app/start/main.ts", line: 1, code: "test_import" }],
    },
    {
      files: { ...catalog, "app/start/main.ts": 'import "../areas/catalog/adapters/batch.js";' },
      at: [
        {
          file: "app/start/main.ts",
          line: 1,
          code: "restricted_import",
          ruleId: "catalog/keep-batch-local",
        },
      ],
    },
  ],
});
