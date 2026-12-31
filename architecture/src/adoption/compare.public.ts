import type { Baseline, Comparison, Discovery, Entry, Observation } from "./contract.ts";
import { BaselineSchema } from "./contract.ts";

/** Parse a versioned baseline from disk or a CI artifact. Unknown fields and versions fail closed. */
export function parseBaseline(text: string): Baseline {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch (cause) {
    throw new Error(
      "Cannot read the architecture baseline. Restore valid JSON from version control.",
      {
        cause,
      },
    );
  }

  return validate(value);
}

function validate(value: unknown): Baseline {
  const parsed = BaselineSchema.safeParse(value);

  if (!parsed.success) {
    const problem = parsed.error.issues[0];
    throw new Error(
      `Invalid architecture baseline at ${problem?.path.join(".") || "root"}. Expected version 1 and valid entries. Restore the reviewed baseline.`,
      { cause: parsed.error },
    );
  }

  return parsed.data;
}

/** One occurrence per line keeps removals easy to review, including repeated identical imports. */
export function formatBaseline(baseline: Baseline) {
  const { version, entries } = validate(baseline);
  const rows = entries.map((entry) => JSON.stringify(entry)).toSorted();
  const body = rows.length ? `\n    ${rows.join(",\n    ")}\n  ` : "";

  return `{\n  "version": ${version},\n  "entries": [${body}]\n}\n`;
}

function takeEntries(entries: readonly Entry[]) {
  const counts = new Map<string, number>();

  for (const entry of entries) {
    const key = JSON.stringify(entry);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return (entry: Entry) => {
    const key = JSON.stringify(entry);
    const count = counts.get(key);

    if (!count) {
      return false;
    }

    counts.set(key, count - 1);
    return true;
  };
}

/**
 * Compare a complete discovery with the reviewed baseline. A protected base also forbids
 * adding allowances in the same change. A stale baseline needs pruning before CI can pass.
 * @example compareBaseline({ current: project.discover(), baseline: parseBaseline(text) })
 */
export function compareBaseline({
  current,
  baseline,
  base,
}: {
  readonly current: Discovery;
  readonly baseline: Baseline;
  readonly base?: Baseline;
}): Comparison {
  const local = validate(baseline).entries;
  const approved = base === undefined ? null : takeEntries(validate(base).entries);
  const unapproved = approved ? local.filter((entry) => !approved(entry)) : [];
  const takeLocal = takeEntries(local);
  const takeCurrent = takeEntries(current.baseline.entries);
  const added: Observation[] = current.observations.filter(({ entry }) => !takeLocal(entry));
  const retired = local.filter((entry) => !takeCurrent(entry));

  return {
    status: added.length || unapproved.length ? "regression" : retired.length ? "stale" : "clean",
    known: current.observations.length - added.length,
    added,
    retired,
    unapproved,
  };
}
