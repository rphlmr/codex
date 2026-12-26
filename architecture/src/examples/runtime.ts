import { defineRules } from "../definitions/rules.public.ts";
import { files, imports } from "../definitions/selectors.public.ts";

const browserFiles = files({ endsWith: [".client.ts", ".client.tsx"] });
const serverFiles = files({ endsWith: [".server.ts", ".server.tsx"] });

export const runtime = defineRules("forbid-import", {
  "browser/no-server": {
    from: browserFiles,
    phase: "runtime",
    target: imports({ to: serverFiles }),
    message: "Load server data on the server and pass the result to the browser.",
  },
});
