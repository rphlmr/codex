import { execFileSync } from "node:child_process";
import * as files from "node:fs";

import type { Issue } from "../engine/model/contract.ts";
import type { Comparison, Discovery } from "./contract.ts";
import { compareBaseline, parseBaseline } from "./compare.public.ts";
import { describeDiscovery, describeResult } from "./output.ts";
import { baselineFile, createBaselineService } from "./service.ts";

type Action =
  | { readonly mode: "discover" | "init" }
  | { readonly mode: "ratchet" | "prune"; readonly base: string | undefined };

interface Command {
  readonly root: string;
  readonly scope: readonly string[];
  readonly values: {
    readonly discover?: boolean;
    readonly baseline?: readonly string[];
    readonly ratchet?: boolean;
    readonly base?: readonly string[];
  };
  readonly inspect: (mode: "discover" | "baseline") => Discovery;
}

function readAction({ values, scope }: Command): Action {
  if (scope.length) {
    throw new Error(
      "Remove path arguments. Discovery, baselines and regression checks require the whole project.",
    );
  }

  const { discover, ratchet, baseline = [], base = [] } = values;

  if (Number(!!discover) + baseline.length + Number(!!ratchet) !== 1 || base.length > 1) {
    throw new Error(
      "Choose one of --discover, --baseline init, --ratchet or --baseline prune. Pass --base once at most.",
    );
  }

  if (ratchet || baseline[0] === "prune") {
    return { mode: ratchet ? "ratchet" : "prune", base: base[0] };
  }

  if (base.length) {
    throw new Error("Use --base with --ratchet or --baseline prune.");
  }

  if (!discover && baseline[0] !== "init") {
    throw new Error(
      "Choose --baseline init to create a reference or --baseline prune to retire fixed debt.",
    );
  }

  return { mode: discover ? "discover" : "init" };
}

function summarize(current: Discovery) {
  const cyclic = current.observations.filter(
    ({ entry }) => entry.code === "file_cycle" || entry.code === "owner_cycle",
  );

  return {
    diagnostics: current.report.issues.length,
    reviews: current.report.reviews.length,
    cyclicImports: cyclic.filter(({ entry }) => entry.code === "file_cycle").length,
    cyclicOwnerImports: cyclic.filter(({ entry }) => entry.code === "owner_cycle").length,
    occurrences: current.observations.length,
  };
}

/** Prepare a full scan. Only init and prune can request a write, after the CLI validates messages. */
export function prepareAdoption(command: Command) {
  const action = readAction(command);
  const service = createBaselineService({
    files,
    execute: execFileSync,
    environment: process.env,
    root: command.root,
  });
  const checking = action.mode === "ratchet" || action.mode === "prune";
  const previous = checking ? service.readLocal() : null;
  const baseline = previous === null ? null : parseBaseline(previous);
  const base = checking && action.base !== undefined ? service.readBase(action.base) : undefined;
  const current = command.inspect(action.mode === "discover" ? "discover" : "baseline");
  const { report, areas, priorities } = current;
  const counts = summarize(current);
  const { mode } = action;

  if (mode === "discover") {
    return {
      report,
      json: {
        mode,
        counts,
        coding: current.coding,
        decisions: current.decisions,
        areas,
        priorities,
      },
      text: () => describeDiscovery(current),
      exit: 0,
    };
  }

  let comparison: Comparison | undefined;

  if (baseline) {
    comparison = compareBaseline({ current, baseline, ...(base && { base }) });
  }

  const write = mode === "init" || (mode === "prune" && comparison?.status === "stale");

  const status = write ? "clean" : comparison?.status;

  return {
    report,
    observations: current.observations,
    json: { mode, counts, file: baselineFile, written: write, status, comparison },
    text: (messages: ReadonlyMap<Issue, string>) =>
      describeResult({ mode, current, comparison, messages }),
    save: write ? () => service.save(current.baseline, previous) : undefined,
    exit: status === "clean" ? 0 : 1,
  };
}
