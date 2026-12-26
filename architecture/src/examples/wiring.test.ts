import { defineProject } from "../definitions/project.public.ts";
import { files, matches } from "../definitions/selectors.public.ts";
import { testLayout, testProject } from "../definitions/testing.public.ts";
import { defineWiring } from "../definitions/wiring.public.ts";

const project = defineProject({
  layout: { extend: { wireServicesIn: ["app/start"], featuresIn: ["app/areas"] } },
  allowWiring: [{ from: "app/start/main.ts", to: "app/areas/orders/store.ts" }],
});

const store = { "app/areas/orders/store.ts": "export const store = 1;" };
const useStore = 'import { store } from "../areas/orders/store.js";';

testProject(project, {
  name: "only main can wire the order store",
  valid: [{ ...store, "app/start/main.ts": useStore }],
  invalid: [
    {
      files: { ...store, "app/start/other.ts": useStore },
      at: [{ file: "app/start/other.ts", line: 1, code: "private_import" }],
    },
  ],
});

const startup = "packages/shop/src/start";
const portal = "apps/portal/src/main.ts";
const workspace = defineProject({
  layout: {
    rootWorkspace: "container",
    production: ["apps", "packages"],
    publicEntries: matches(/\.public\.tsx?$/),
    ownership: [{ under: "packages/shop/src/areas", by: "feature" }],
    composition: [startup],
  },
  allowWiring: defineWiring([
    { from: portal, to: files({ composition: startup }), resolution: "package_export" },
  ]),
});

testLayout(workspace, {
  name: "only TypeScript public entries mark nested features in this workspace",
  expect: {
    "packages/shop/src/areas/cart/price/read.public.ts": {
      role: "entry",
      owner: "packages/shop/src/areas/cart/price",
    },
    "packages/shop/src/areas/cart/tax/read.public.js": {
      role: "internal",
      owner: "packages/shop/src/areas/cart",
    },
  },
});

const packages = {
  "package.json": JSON.stringify({ workspaces: ["apps/*", "packages/*"] }),
  "apps/portal/package.json": JSON.stringify({ name: "@shop/portal" }),
  "packages/shop/package.json": JSON.stringify({
    name: "@shop/store",
    exports: { "./start": "./src/start/open.public.ts" },
  }),
  [`${startup}/open.public.ts`]: "export const open = () => 1;",
};
const openStore = 'import { open } from "@shop/store/start";';

testProject(workspace, {
  name: "only the portal entry may load the startup export, and only through the package",
  valid: [{ ...packages, [portal]: openStore }],
  invalid: [
    {
      files: { ...packages, [portal]: 'import "../../../packages/shop/src/start/open.public.js";' },
      at: [{ file: portal, line: 1, code: "package_boundary" }],
    },
    {
      files: { ...packages, "apps/portal/src/view.ts": openStore },
      at: [{ file: "apps/portal/src/view.ts", line: 1, code: "composition_import" }],
    },
  ],
});
