import { defineProject } from "../definitions/project.public.ts";
import { testLayout, testRule } from "../definitions/testing.public.ts";
import { runtime } from "./runtime.ts";

const project = defineProject({ rules: [runtime] });
const browser = "src/shop/entry.client.tsx";
const server = "src/shop/load.server.ts";
const fixture = {
  "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "shop/*": ["./src/shop/*"] } } }),
  [server]: "export type Order = string;",
};

testLayout(project, {
  name: "the shop alias resolves to a source in the same feature",
  files: { ...fixture, [browser]: 'import "shop/load.server";' },
  expect: {
    [browser]: { owner: "src/shop" },
    [server]: { owner: "src/shop" },
  },
  imports: [
    {
      file: browser,
      specifier: "shop/load.server",
      phase: "runtime",
      resolution: "source",
      target: server,
    },
  ],
});

testRule(runtime, {
  project,
  id: "browser/no-server",
  valid: [
    { ...fixture, [browser]: 'import type { Order } from "shop/load.server";' },
    { ...fixture, [browser]: 'import "shop/load";', "src/shop/load.ts": "" },
    { ...fixture, "src/shop/entry.server.ts": 'import "shop/load.server";' },
  ],
  invalid: [
    {
      files: { ...fixture, [browser]: 'import "shop/load.server";' },
      at: [{ file: browser, line: 1 }],
    },
    {
      files: { ...fixture, "src/shop/basket.client.ts": 'import "./load.server.js";' },
      at: [{ file: "src/shop/basket.client.ts", line: 1 }],
    },
  ],
});
