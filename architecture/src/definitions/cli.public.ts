import { basename } from "node:path";
import { parseArgs } from "node:util";

import type { Architecture } from "../engine/config/contract.ts";
import type { Issue, Review, Source } from "../engine/model/contract.ts";
import type { Project } from "./project.public.ts";
import type { Messages } from "./messages.public.ts";

export interface CheckerOptions {
  /** Load the local policy lazily so --help works without installing the checker dependencies. */
  readonly project: () => Promise<{ default: Project | Architecture }>;
  readonly messages?: Messages;
  readonly format?: "standard" | "compact";
  /** JSON always retains message, code, ruleId and any nested boundary. */
  readonly messageKey?: "displayMessage" | "originalMessage";
}

// Keep the raw diagnostics stable for JSON consumers and project-specific formatters.
const terminalMessages: Messages = {
  package_boundary: ({ dependency, issue }) => {
    if (dependency?.resolution === "source") {
      return issue.message;
    }

    const name = dependency?.specifier ?? issue.target;
    const subject = name ? JSON.stringify(name) : "this import";
    return `Cannot verify a package export for ${subject}. Check the public entry with --trace-imports.`;
  },
};

function formatIssue(issue: Issue | Review, message: string) {
  const { file, line, column, code } = issue;
  const rule = "ruleId" in issue ? ` [${issue.ruleId}]` : "";
  const description = `${file}:${line}:${column} [${code}]${rule} ${message}`;

  if (issue.code !== "private_import" || issue.remedy !== "allow_wiring") {
    return description;
  }

  const pair = `{ from: ${JSON.stringify(file)}, to: ${JSON.stringify(issue.target)} }`;

  return `${description}\n  If intentional, add to allowWiring in project.ts\n  ${pair}`;
}

function formatSource({ file, owner, role, composition, workspace, usage }: Source) {
  const feature = owner ? `feature ${owner}` : "no feature";
  const visibility = role === "internal" && owner ? "private" : role;
  const label = {
    entry: "public",
    private: "private",
    internal: "internal",
    test: "test",
    support: "test support",
  };
  const wiring = composition ? ` | service wiring in ${composition}` : "";
  const location =
    workspace === null ? "outside packages" : workspace ? `package ${workspace}` : "root package";

  return `${file} | ${feature} | ${label[visibility]}${wiring} | ${usage} | ${location}`;
}

function formatCount(amount: number, name: string) {
  return `${amount} ${name}${amount === 1 ? "" : "s"}`;
}

async function loadEngine() {
  try {
    return await import("./inspection.ts");
  } catch (cause) {
    if (
      cause instanceof Error &&
      "code" in cause &&
      (cause.code === "ERR_MODULE_NOT_FOUND" || cause.code === "ERR_PACKAGE_PATH_NOT_EXPORTED") &&
      /(?:\btypescript\b|\bzod\b)/.test(cause.message)
    ) {
      throw new Error(
        `Check your devDependencies. The checker uses TypeScript 7.1.2 and Zod 4.6.7.\n${cause.message}`,
        { cause },
      );
    }

    throw cause;
  }
}

async function readPolicy(load: CheckerOptions["project"]) {
  try {
    const policy = await load();

    if (!("default" in policy)) {
      throw new Error("Export the project policy with export default.");
    }

    return policy;
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new Error(`Cannot load project.ts. ${detail}`, { cause });
  }
}

async function run(options: CheckerOptions) {
  const { values, positionals } = parseArgs({
    options: {
      root: { type: "string", default: "." },
      explain: { type: "boolean" },
      "trace-imports": { type: "boolean" },
      json: { type: "boolean" },
      details: { type: "boolean" },
      discover: { type: "boolean" },
      baseline: { type: "string", multiple: true },
      ratchet: { type: "boolean" },
      base: { type: "string", multiple: true },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: true,
  });

  if (values.help) {
    console.log(`Usage: node tools/architecture/${basename(process.argv[1] ?? "check.ts")} [options] [path ...]

Start with DECISIONS.md beside this script, then edit project.ts.
Before saving a baseline, try a repair with testAdoption in ADOPTION.md.
Paths limit the report while keeping the full graph.

  --root DIRECTORY  Inspect this directory instead of the current one.
  --explain         Show each selected file's owner, visibility, wiring, usage and workspace.
  --trace-imports   Show how each import from a selected file resolves, including external names.
  --discover        Show decisions to test, owners and recurring problems without writing files.
  --baseline init   Record the reviewed inventory once in architecture.baseline.json.
  --ratchet         Check for regressions and resolved debt against that file.
  --baseline prune  Remove resolved entries only when there are no regressions.
  --base SHA        Also verify baseline changes against a protected commit with --ratchet or prune.
  --details         Include known findings and compact signature reviews. Computed loads are always shown.
  --json            Print file and import counts, issues and any reviews.
  -h, --help        Show this help.

Without a mode the check stays strict. Adoption modes require a full scan without path arguments.
Exit codes: 0 successful, 1 violations or stale baseline, 2 incomplete scan or invalid input.`);

    return 0;
  }

  if (!values.root) {
    throw new Error("Provide a directory after --root.");
  }

  const { inspectPolicy, inspectInventory } = await loadEngine();
  if (
    options.format !== undefined &&
    options.format !== "standard" &&
    options.format !== "compact"
  ) {
    throw new Error("Choose standard or compact for the output format.");
  }
  const key = options.messageKey ?? "displayMessage";
  if (key !== "displayMessage" && key !== "originalMessage") {
    throw new Error("Choose displayMessage or originalMessage for the additional message field.");
  }
  const project = await readPolicy(options.project);
  const adoption =
    values.discover || values.ratchet || values.baseline || values.base
      ? (await import("../adoption/cli.public.ts")).prepareAdoption({
          root: values.root,
          scope: positionals,
          values,
          inspect: (mode) =>
            inspectInventory({ project: project.default, options: { root: values.root }, mode }),
        })
      : null;
  const report =
    adoption?.report ??
    inspectPolicy({ project: project.default, options: { root: values.root, scope: positionals } });
  const { sources, selected, dependencies, issues, reviews } = report;
  const files = sources.filter((source) => source.role !== "test").length;
  const scope = values.explain || values["trace-imports"] ? new Set(selected) : null;
  const explained =
    scope && values.explain ? sources.filter(({ file }) => scope.has(file)) : undefined;
  const traced =
    scope && values["trace-imports"]
      ? dependencies.filter(({ file }) => scope.has(file))
      : undefined;
  const compact = options.format === "compact";
  const messagePolicy =
    options.messages === undefined &&
    !values.json &&
    issues.some((issue) => issue.code === "package_boundary")
      ? terminalMessages
      : options.messages;
  const advice =
    messagePolicy === undefined
      ? undefined
      : (await import("./messages.public.ts")).createMessageFormatter(report, messagePolicy);
  // A single strict finding can represent bindings with different project advice.
  const messages = new Map(issues.map((issue) => [issue, advice?.(issue) ?? issue.message]));
  if (adoption?.observations && advice) {
    for (const { issue } of adoption.observations) {
      if (issue && !messages.has(issue)) {
        messages.set(issue, advice(issue));
      }
    }
  }

  adoption?.save?.();

  if (values.json) {
    const display = (issue: Issue) => ({ ...issue, [key]: messages.get(issue) ?? issue.message });
    const result = adoption?.json;
    const comparison = result?.comparison;
    const details =
      advice && comparison
        ? {
            ...result,
            comparison: {
              ...comparison,
              added: comparison.added.map((observation) =>
                observation.issue
                  ? { ...observation, issue: display(observation.issue) }
                  : observation,
              ),
            },
          }
        : result;
    const reviewItems = advice
      ? reviews.map((item) => ({ ...item, [key]: item.message }))
      : reviews;
    console.log(
      JSON.stringify({
        files,
        imports: dependencies.length,
        issues: advice ? issues.map(display) : issues,
        ...(details && { adoption: details }),
        ...(reviews.length || compact ? { reviews: reviewItems } : {}),
        ...(explained ? { sources: explained } : {}),
        ...(traced ? { dependencies: traced } : {}),
      }),
    );
  } else {
    for (const source of explained ?? []) {
      console.log(formatSource(source));
    }

    for (const { file, line, column, phase, resolution, specifier, target } of traced ?? []) {
      const location = `${file}:${line}:${column}`;
      const name = JSON.stringify(specifier);
      console.log(
        `${location} [${phase}/${resolution}] ${name} -> ${target ?? "(no project file)"}`,
      );
    }

    if (adoption) {
      console.log(adoption.text(messages).join("\n"));
    }

    if (!adoption || values.details) {
      for (const issue of issues) {
        const message = messages.get(issue) ?? issue.message;
        console.log(
          compact ? `${issue.file}:${issue.line} [issue] ${message}` : formatIssue(issue, message),
        );
      }
    }

    let loads = 0;
    for (const review of reviews) {
      if (review.code === "dynamic_import") {
        loads++;
      } else if (compact && !values.details) {
        continue;
      }

      console.log(
        compact
          ? `${review.file}:${review.line} [review] ${review.message}`
          : `Review: ${formatIssue(review, review.message)}`,
      );
    }

    if (adoption) {
      return adoption.exit;
    }

    const pending = loads ? ` ${formatCount(loads, "computed load")} for review.` : "";
    if (compact) {
      console.log(
        `Checked ${selected.length}/${files} source files. ${formatCount(issues.length, "issue")}.${pending} ${formatCount(reviews.length - loads, "signature")} for review (--details).`,
      );
    } else {
      const summary = `Checked ${formatCount(files, "file")} and ${formatCount(dependencies.length, "import")}.`;
      console.log(`${summary} Found ${formatCount(issues.length, "violation")}.${pending}`);
    }
  }

  return adoption?.exit ?? (issues.length ? 1 : 0);
}

/** Execute the local checker's CLI. A caller controls the policy, the command line selects scope. */
export async function runChecker(options: CheckerOptions) {
  try {
    return await run(options);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    console.error(message.replaceAll("config.extends[0]", "project.ts"));
    return 2;
  }
}
