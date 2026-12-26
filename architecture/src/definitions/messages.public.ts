import type { Dependency, Issue, IssueCode, Report, Source } from "../engine/model/contract.ts";
import { getSiteKey, issueCodes } from "../engine/model/contract.ts";
import { handleInvalidPromise, isSynchronous } from "../engine/config/validation.public.ts";
import { assertRecord } from "./contract.ts";

type Finding<Code extends IssueCode> = Issue & { readonly code: Code };

export interface MessageContext<Code extends IssueCode = IssueCode> {
  readonly issue: Finding<Code>;
  readonly from: Source | undefined;
  readonly to: Source | undefined;
  /** A unique dependency at the reported site, including the first hop of a cycle. */
  readonly dependency: Dependency | undefined;
  /** The unique dependency only when its destination is the target of this finding. */
  readonly direct: Dependency | undefined;
  readonly ambiguous: boolean;
}

type Advice<Code extends IssueCode> = (context: MessageContext<Code>) => string | undefined;
export type Messages = { readonly [Code in IssueCode]?: string | Advice<Code> };

/** Customize the displayed advice. Return undefined to keep the scanner's wording. */
export function defineMessages(messages: Messages): Messages {
  assertRecord(messages, "messages");
  const values = { ...messages };
  for (const [code, value] of Object.entries(values)) {
    if (!Object.hasOwn(issueCodes, code)) {
      throw new Error(`Unknown diagnostic code "${code}".`);
    }

    if (isSynchronous(value)) {
      continue;
    }

    validate(value, code);
  }

  return Object.freeze(values);
}

function validate(value: unknown, code: string): string {
  if (typeof value !== "string" || !value.trim()) {
    handleInvalidPromise(value);

    throw new Error(`Provide a nonempty synchronous message for "${code}".`);
  }

  return value;
}

/** Index one complete report once. A formatter receives detached facts and cannot edit the findings. */
export function createMessageFormatter(report: Report, input: Messages) {
  const messages = defineMessages(input);
  const sources = new Map(report.sources.map((source) => [source.file, source]));
  const edges = Map.groupBy(report.dependencies, getSiteKey);

  return (issue: Issue): string => {
    const advice = messages[issue.code];

    if (typeof advice !== "function") {
      return advice ?? issue.message;
    }

    const choices = edges.get(getSiteKey(issue)) ?? [];
    const dependency = choices.length === 1 ? choices[0] : undefined;
    const context: MessageContext = {
      issue,
      from: sources.get(issue.file),
      to: issue.target ? sources.get(issue.target) : undefined,
      dependency,
      direct: issue.target && dependency?.target === issue.target ? dependency : undefined,
      ambiguous: choices.length > 1,
    };
    // Indexing by the finding's own discriminant pairs it with the matching callback.
    const result = (advice as Advice<IssueCode>)(structuredClone(context));
    return result === undefined ? issue.message : validate(result, issue.code);
  };
}
