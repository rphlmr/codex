import { runChecker } from "./definitions/cli.public.ts";

process.exitCode = await runChecker({ project: () => import("./project.ts") });
