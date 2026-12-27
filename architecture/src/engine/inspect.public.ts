import type { Architecture, Checked } from "./config/contract.ts";
import type { Evidence, Report } from "./model/contract.ts";
import type { ProjectOptions, SourceEdit } from "./project/contract.ts";
import { analyze } from "./analyze.ts";
import { resolveOptions } from "./config/resolve.public.ts";
import { scanProject } from "./project/scan.public.ts";

/**
 * Check a complete project and report violations affecting the requested paths.
 * The optional factory receives the canonical inventory once, before the report is scoped.
 * Pass your project policy in extends. Invalid input, unreadable sources and empty selections throw.
 * @example inspectProject({ extends: [project], scope: ["src/features/catalog"] })
 */
export function inspectProject<Keys extends string = never>(
  options: ProjectOptions = {},
  configure?: (files: readonly string[]) => Checked<Pick<Architecture, "owner" | "rules">, Keys>,
): Report {
  return inspectConfigured({ options, configure });
}

/** Bind the inventory once for both the strict report and optional comparison facts. */
export function inspectConfigured<Keys extends string = never>({
  options,
  configure,
  evidence,
  edit,
}: {
  readonly options: ProjectOptions;
  readonly configure?:
    | ((files: readonly string[]) => Checked<Pick<Architecture, "owner" | "rules">, Keys>)
    | undefined;
  readonly evidence?: Evidence | undefined;
  readonly edit?: SourceEdit | undefined;
}): Report {
  const { root = process.cwd(), policy, withInventory, ...input } = resolveOptions(options);
  const capture = evidence ? { evidence } : {};
  const graph = scanProject(
    { ...input, ...policy, ...capture, ...(edit && { edit }), root },
    (files) => (configure ? withInventory(configure(files)) : policy),
  );

  return analyze({ ...graph, ...capture });
}
