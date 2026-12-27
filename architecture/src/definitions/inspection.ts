import { z } from "zod";

import type { Discovery } from "../adoption/contract.ts";
import type { Architecture } from "../engine/config/contract.ts";
import type { Evidence, Report } from "../engine/model/contract.ts";
import type { SourceEdit } from "../engine/project/contract.ts";
import type { Rule } from "./rules.public.ts";
import { summarizeProject } from "../adoption/discover.public.ts";
import { inspectConfigured } from "../engine/inspect.public.ts";
import { parseDefinition } from "../engine/config/validation.public.ts";
import { assertRecord } from "./contract.ts";

const ScanSchema = z.strictObject({
  root: z.string().min(1).exactOptional(),
  scope: z.array(z.string()).readonly().exactOptional(),
  signal: z.instanceof(AbortSignal).exactOptional(),
});

export type Scan = z.input<typeof ScanSchema>;

/** The command controls reporting scope. The project alone owns the full inventory. */
export function readScan(options: Scan) {
  assertRecord(options, "scan options");

  const scan = parseDefinition(ScanSchema, options);
  scan.signal?.throwIfAborted();

  return scan;
}

/** Tests check the active definition in the same factory invocation that supplies the inventory. */
export const inspectBoundRule = Symbol("inspect a registered rule");
export const gitFixture = Symbol("initialize a Git fixture");

export interface Binding {
  readonly id: string;
  readonly rule: Rule;
}

export interface Request {
  readonly binding?: Binding | undefined;
  readonly evidence?: Evidence;
  readonly edit?: SourceEdit | undefined;
}

export interface Inspectable {
  readonly [inspectBoundRule]: (options: Scan, request: Request) => Report;
}

export function inspectPolicy({
  project,
  options,
  evidence,
  edit,
}: {
  readonly project: Inspectable | Architecture;
  readonly options: Scan;
  readonly evidence?: Evidence;
  readonly edit?: SourceEdit | undefined;
}): Report {
  if (project && typeof project === "object" && inspectBoundRule in project) {
    return project[inspectBoundRule](options, { ...(evidence && { evidence }), edit });
  }

  if (edit || (project && typeof project === "object" && "inspect" in project)) {
    throw new Error("Use the original project. Combine rule groups before calling defineProject.");
  }

  return inspectConfigured({ options: { ...readScan(options), extends: [project] }, evidence });
}

/** Baseline commands need identities, without the extra facts used only for discovery. */
export function inspectInventory({
  project,
  options,
  mode,
  edit,
}: {
  readonly project: Inspectable | Architecture;
  readonly options: Omit<Scan, "scope">;
  readonly mode: "discover" | "baseline";
  readonly edit?: SourceEdit;
}): Discovery & Required<Pick<Discovery, "coding" | "decisions">> {
  const scan = readScan(options);

  if ("scope" in scan) {
    throw new Error(
      "Run discovery and baseline checks on the whole project. Remove the path selection.",
    );
  }

  const coding = { noLintDisable: 0, maxParameters: 0, kebabCasePaths: 0, explicitMembers: 0 };
  const evidence: Evidence = {
    coding,
    ...(mode === "discover" && { discovery: { uncheckedLint: 0, firstUnchecked: null } }),
    cycles: [],
    imports: new Map(),
    aliases: new Map(),
    outputs: new Map(),
    restricted: new Map(),
    subjects: new Map(),
  };
  const report = inspectPolicy({ project, options: scan, evidence, edit });

  return { ...summarizeProject({ report, evidence }), coding };
}
