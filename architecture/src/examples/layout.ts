import { defineProject } from "../definitions/project.public.ts";
import { defineRules } from "../definitions/rules.public.ts";
import { files, imports } from "../definitions/selectors.public.ts";

export default defineProject({
  layout: {
    rootWorkspace: "container",
    production: ["apps", "services"],
    publicEntries: "public-only",
    ownership: [
      { under: "apps/shop/areas", by: "feature" },
      { under: "apps/jobs", by: "folder", groups: ["scheduled"], stopAt: ["shared"] },
      { under: "services", by: "layer", layers: ["logic", "storage"], standalone: ["startup"] },
    ],
    composition: ["services/startup"],
  },
  rules: ({ inLayer }) => [
    defineRules("forbid-import", {
      "storage/use-port": {
        from: files({ except: [inLayer("storage"), { under: "services/startup" }] }),
        target: imports({ to: inLayer("storage") }),
        message: "Ask for a storage port and inject it at startup.",
      },
    }),
  ],
});
