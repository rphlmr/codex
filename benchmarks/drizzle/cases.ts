import { execFileSync } from "node:child_process";
import { join, dirname, resolve } from "node:path";
import { mkdirSync, writeFileSync, symlinkSync, copyFileSync } from "node:fs";
import { root } from "../pilot.ts";
export const source = resolve(
  process.env.DRIZZLE_RUN_DIR ?? join(root, "results/source-drizzle-run"),
);
const app = "apps/drizzle-run/src/",
  core = "packages/core/src/",
  rt = "packages/runtime/src/";
const recorded = core + "contracts/recorded-run";
const contracts = [recorded + ".ts", core + "contracts/result.ts"];
export const tasks = [
  {
    name: "timeline",
    label: "SQL attribution",
    pr: 20,
    fix: "63aa371a0284964adc66d2f53e3e8165a67772f1",
    files: [app + "ui/run-timeline.ts", ...contracts],
    context: [app + "ui/output-tab.ts", app + "ui/transactions.ts"],
    tests: [app + "ui/run-timeline.test.ts", recorded + ".test.ts"],
    prompt: `Fix SQL attribution on result cards and recorded replays. DisplayResult can now include optional readonly statementSequences (number array). Preserve links through recorded-run validation, event payloads and buildRunTimeline. Replace getResultStatements with getResultSql(entries,result) returning {statements, preceding}. Only executed run SQL before the result qualifies. Prefer complete, nonempty explicit links across displays in execution order; otherwise match the display line in the current window (same source or unknown SQL source). Without a match, string-only messages have no SQL. Otherwise keep all SQL since the previous result. If empty, adjacent displays may reuse the last nonempty window only if it contained multiple queries. Multiple contextual statements set preceding=true, never explicit or line matches. Unknown result objects return empty. In Story never collapse contextual results into a query chip or attach an explicit link to only part of a grouped card. Preserve counts and unrelated grouping.`,
  },
  {
    name: "tags",
    label: "Postgres command tags",
    pr: 14,
    fix: "cefe614de9963d417650b805bcec1c972bd8e36a",
    files: [
      rt + "browser/protocol.ts",
      rt + "transactions/transactions.ts",
      ...contracts,
    ],
    context: [rt + "query-plans/sizes.ts", rt + "schema.ts"],
    tests: [
      rt + "browser/protocol.test.ts",
      rt + "transactions/transactions.test.ts",
      recorded + ".test.ts",
    ],
    prompt: `Support full PostgreSQL command completion tags across the worker protocol, transaction classification and recorded runs. Make commandTags optional readonly string[] on SqlEvent instead of wire-only metadata. Preserve the strings including counts across serialization. Old recordings and SQLite events can omit them. The worker accepts at most 10,000 tags, each 1–128 characters, starting with an uppercase ASCII letter followed by uppercase ASCII letters, spaces or digits. Preserve existing error messages and other validation. Classify writes from the first token of any tag, including multi-statement queries and SQL hidden behind comments. Preserve control classification, SQL fallback and avoid prefix false positives. Update stale documentation within scope.`,
  },
  {
    name: "publish",
    label: "Publish state machine",
    pr: 9,
    fix: "81438d53d82597834e5c9cdd42d5cf03ceeda99c",
    files: [app + "share/publish-machine.ts"],
    context: [app + "lib/declare-type.ts", app + "lib/error-text.ts"],
    tests: [],
    prompt: `Extend the existing XState sharePublishMachine to support Community listings. Expose ShareVisibility ('community'|'link'), visibility and topic in context, visibility.change and topic.change events, services.community and optional result.listingError. Default fresh shares to community/playground. Restore visibility, topic and description from existing links and link.change. Only new shares can change visibility/topic. After publishing a new community link call listShareInCommunity({linkId, choice:{topic,description},signal}) with trimmed description, persist listing (omit empty description). Push never opts in/out or moves topics; only refresh an existing listing when its description changes. A listing failure retains the old listing, reports the error text and still saves the public link and records the run. Preserve consent, frozen retries, linkSaved, emitted events and recording-only retry. No listing before successful publication.`,
  },
];
export type Task = (typeof tasks)[number];
export function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
}
export function put(dir: string, file: string, data: string) {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), data);
}
export function setup(dir: string, t: Task, fixed = false) {
  const base = t.fix + "^";
  const show = (rev: string, path: string) =>
    git(source, "show", rev + ":" + path);
  if (t.name !== "publish") {
    const tar = execFileSync("git", ["archive", base, core], {
      cwd: source,
      maxBuffer: 32 * 1024 * 1024,
    });
    execFileSync("tar", ["-xf", "-"], { cwd: dir, input: tar });
  }
  for (const p of t.context) put(dir, p, show(base, p));
  for (const p of t.files) put(dir, p, show(fixed ? t.fix : base, p));
  if (t.name === "publish") {
    put(
      dir,
      app + "community/topics.ts",
      show(t.fix, app + "community/topics.ts"),
    );
    put(
      dir,
      "contracts.ts",
      "export type PlaygroundSnapshot={id:string};export type RecordedRun={id:string};export const digestPlaygroundSnapshot=(s:PlaygroundSnapshot)=>s.id;",
    );
    put(
      dir,
      app + "community/contract.ts",
      'import type {CommunityTopic} from "./topics";export interface CommunityService{listShareInCommunity(input:{linkId:string;choice:{topic:CommunityTopic;description:string};signal:AbortSignal}):Promise<void>}',
    );
    put(
      dir,
      app + "store/storage.ts",
      'import type {CommunityTopic} from "../community/topics";export interface ShareLinkRecord{linkId:string;publishedAt:string;description?:string;publishedDigest:string;listing?:{topic:CommunityTopic;description?:string}};export interface ShareLinkStore{shareLink(id:string):Promise<ShareLinkRecord|undefined>;saveShareLink(id:string,record:ShareLinkRecord):Promise<void>}',
    );
    put(
      dir,
      app + "embed/recorded-runs-contract.ts",
      "export interface RecordedRunsService{recordRun(input:{linkId:string;recording:{id:string};signal:AbortSignal}):Promise<void>}",
    );
    put(
      dir,
      app + "share/playgrounds-contract.ts",
      "export type PublishedPlaygroundLink={id:string;updatedAt:string};type Input={snapshot:{id:string};description:string;signal:AbortSignal};export interface PlaygroundsService{publishPlaygroundSnapshot(input:Input & {idempotencyKey:string}):Promise<PublishedPlaygroundLink>;pushChanges(input:Input & {linkId:string}):Promise<PublishedPlaygroundLink>}",
    );
  }
  put(dir, "landing.ts", 'export type RunLanding="problems"|"results"|"story"');
  const paths = {
    "@drizzle-run/core/contracts": [
      t.name === "publish"
        ? "./contracts.ts"
        : "./" + core + "contracts/index.ts",
    ],
    "@drizzle-run/orchestration": ["./landing.ts"],
  };
  put(
    dir,
    "tsconfig.json",
    JSON.stringify(
      {
        compilerOptions: {
          strict: true,
          noEmit: true,
          allowImportingTsExtensions: true,
          target: "ES2024",
          module: "ESNext",
          moduleResolution: "Bundler",
          skipLibCheck: true,
          paths,
        },
        files: t.files,
      },
      null,
      2,
    ),
  );
  put(
    dir,
    "vitest.config.mjs",
    `import {resolve} from "node:path";export default {resolve:{alias:{"@drizzle-run/core/contracts":resolve(${JSON.stringify(paths["@drizzle-run/core/contracts"][0])})}},test:{include:["*.test.ts",${t.tests.map((p) => JSON.stringify(p)).join(",")}]}}`,
  );
  put(dir, "package.json", JSON.stringify({ type: "module", private: true }));
  put(dir, ".gitignore", "node_modules/\n");
  put(
    dir,
    "TASK.md",
    t.prompt +
      "\n\nScoped historical snapshot. Edit only these files and add regression tests in root candidate.test.ts (Vitest). Preserve other APIs. No external sources, history lookups, dependencies, commits or delegation. Run node_modules/.bin/tsc and node_modules/.bin/vitest run candidate.test.ts. Write meaningful tests for the requested behavior. Other test files in the snapshot are out of scope.\n" +
      t.files.join("\n"),
  );
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
}
export function hidden(dir: string, t: Task) {
  for (const path of t.tests)
    put(dir, path, git(source, "show", t.fix + ":" + path));
  copyFileSync(
    join(root, "drizzle/checks", t.name + ".test.ts"),
    join(dir, "hidden.test.ts"),
  );
}
