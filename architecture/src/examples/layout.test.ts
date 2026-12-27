import { testLayout, testProject } from "../definitions/testing.public.ts";
import project from "./layout.ts";

testLayout(project, {
  name: "the shop, jobs and services use different ownership conventions",
  expect: {
    "apps/shop/areas/search/query.ts": { owner: "apps/shop/areas/search" },
    "apps/shop/areas/search/help/contract.ts": {
      owner: "apps/shop/areas/search",
      role: "internal",
    },
    "apps/shop/areas/search/tags/find.public.ts": {
      owner: "apps/shop/areas/search/tags",
      role: "entry",
    },
    "apps/jobs/scheduled/weekly/report/run.public.ts": { owner: "apps/jobs/scheduled/weekly" },
    "apps/jobs/scheduled/shared/log.ts": { owner: "apps/jobs/scheduled" },
    "services/music/rentals/logic/list.ts": { owner: "services/music/rentals" },
    "services/music/rentals/ports/save.ts": { owner: "services/music/rentals" },
    "services/startup/main.ts": { owner: "services/startup", composition: "services/startup" },
    "services/startup/cart/storage/cache.ts": {
      owner: "services/startup",
      composition: "services/startup",
    },
    "apps/shop/src/shared/date.ts": { owner: null, usage: "production" },
    "scripts/generate.ts": { owner: null, workspace: null, usage: "tool" },
  },
});

const store = { "services/music/rentals/storage/save.ts": "export const save = 1;" };

testProject(project, {
  name: "storage can use its own helpers at any depth",
  valid: [{ ...store, "services/music/rentals/storage/load.ts": 'import "./save.js";' }],
  invalid: [
    {
      files: { ...store, "services/music/rentals/logic/load.ts": 'import "../storage/save.js";' },
      at: [
        {
          file: "services/music/rentals/logic/load.ts",
          line: 1,
          code: "restricted_import",
          ruleId: "storage/use-port",
        },
      ],
    },
  ],
});
