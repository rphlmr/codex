import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { z } from "zod";

import { makeChecker, makeConsumer } from "../test/consumer/fixture.ts";
import { makeProject } from "../test/project/fixture.ts";

const FindingSchema = z.object({ file: z.string(), code: z.string(), line: z.number() });
const ReportSchema = z.object({
  files: z.number(),
  imports: z.number(),
  issues: z.array(FindingSchema),
  reviews: z.array(FindingSchema).optional(),
});

function readReport(output: string) {
  return ReportSchema.parse(JSON.parse(output));
}

await describe("source checker", async () => {
  await it("should explain setup even before the project has installed dev dependencies", () => {
    using app = makeConsumer();
    const copy = app.copy();
    assert.match(copy.stdout, /DECISIONS\.md/);
    const help = app.check(["--help"]).stdout;
    assert.match(help, /project\.ts/);
    assert.match(help, /DECISIONS\.md/);
    assert.match(help, /testAdoption.*ADOPTION\.md/);
    const missing = app.check(["--json"], 2);
    assert.equal(missing.stdout, "");
    assert.match(missing.stderr, /TypeScript.*Zod/);
  });

  await it("should reject an empty application even with the checker present and check its own sources on request", () => {
    using app = makeChecker();

    assert.match(app.check([], 2).stderr, /src\/.*\/contract\.ts/);
    const report = readReport(app.check(["--json", "--root", "tools/architecture"]).stdout);

    assert.ok(report.files > 20);
    assert.ok(report.imports > report.files);
    assert.deepEqual(report.issues, []);
    assert.equal(report.reviews, undefined);
  });

  await it("should exclude only this checker and catch any application importing it", () => {
    using app = makeChecker();
    app.write(
      "tools/architecture-extra/run.ts",
      'import "../architecture/engine/inspect.public.ts";',
    );
    app.write("src/app/run.ts", 'import "../../tools/architecture/project.ts";');
    app.write("tools/other/BadName.ts", "throw Error('Never execute inspected code');");

    const starter = readReport(app.check(["--json"], 1).stdout);
    assert.deepEqual(
      starter.issues.map((issue) => issue.code),
      ["outside_project", "outside_project"],
    );

    app.configure(
      app
        .read("tools/architecture/project.ts")
        .replace("// kebabCasePaths: true", "kebabCasePaths: true"),
    );
    const report = readReport(app.check(["--json"], 1).stdout);

    assert.equal(report.files, 3);
    assert.equal(report.imports, 2);
    assert.deepEqual(report.issues, [
      { file: "src/app/run.ts", code: "outside_project", line: 1 },
      { file: "tools/architecture-extra/run.ts", code: "outside_project", line: 1 },
      { file: "tools/other/BadName.ts", code: "source_path", line: 1 },
    ]);
  });

  await it("should keep its own policy when scanning another root and never load that project's modules", () => {
    using app = makeChecker();
    using subject = makeProject({
      "tools/architecture/project.ts": 'throw new Error("Untrusted project code");',
      "src/run.ts": "export const total = 100;",
    });

    app.configure("throw new Error('Local policy executed');");
    assert.match(app.check(["--help"]).stdout, /--root/);
    assert.match(app.check(["--root", subject.root], 2).stderr, /Local policy executed/);
    app.configure("export default {};");
    const report = readReport(app.check(["--root", subject.root, "--json"]).stdout);

    assert.deepEqual(report, { files: 2, imports: 0, issues: [] });
    assert.match(app.check(["--config", "arbitrary.ts"], 2).stderr, /Unknown option/);
    assert.match(app.check(["--allow-wiring", "one.ts=two.ts"], 2).stderr, /Unknown option/);
  });

  await it("should report incoming imports, keep the full graph and reject missing or escaping scopes", () => {
    using app = makeChecker();
    app.write("src/agenda/read.ts", 'import "../dates/contract.js";');
    app.write("src/dates/contract.ts", "export interface Day {}");
    app.write("src/dates/parse.ts", "throw Error('Never execute inspected code');");

    const clean = app.check(["--json"]);
    assert.deepEqual(readReport(clean.stdout), { files: 3, imports: 1, issues: [] });

    app.write("src/agenda/read.ts", '\n  import "../dates/parse.js";');
    const invalid = app.check(["src/dates/"], 1);
    assert.match(invalid.stdout, /src\/agenda\/read.ts:2:3 \[private_import\]/);
    assert.match(invalid.stdout, /Checked 3 files and 1 import\. Found 1 violation\./);
    assert.doesNotMatch(invalid.stdout, /allowWiring/);

    const missing = app.check(["src/does-not-exist"], 2);
    assert.match(missing.stderr, /does-not-exist/);
    assert.equal(missing.stdout, "");
    assert.match(app.check(["../"], 2).stderr, /outside the project/);
  });

  await it("should explain selected owners without losing errors from incoming imports", () => {
    using app = makeChecker();
    app.write("src/catalog/contract.ts", "");
    app.write("src/catalog/service.ts", "");
    app.write("src/composition/main.ts", 'import "../catalog/service.js";');

    const text = app.check(["--explain", "src/catalog"], 1).stdout;
    assert.ok(text.includes("src/catalog/contract.ts | feature src/catalog | public"));
    assert.ok(text.includes("src/catalog/service.ts | feature src/catalog | private"));
    assert.ok(text.includes("private | production | root package"));
    assert.ok(text.includes("src/composition/main.ts:1:1 [private_import]"));
    assert.ok(!text.includes("service wiring in src/composition"));

    const result = app.check(["--explain", "--json", "src/composition"], 1);
    const report = JSON.parse(result.stdout);

    assert.equal(report.files, 3);
    assert.equal(report.sources.length, 1);
    assert.equal(report.sources[0].file, "src/composition/main.ts");
    assert.equal(report.sources[0].composition, "src/composition");
    assert.equal(report.issues[0].code, "private_import");
    assert.match(
      app.check(["--explain", "src/composition"], 1).stdout,
      /service wiring in src\/composition/,
    );
  });

  await it("should block public aliases and cycles even with a scope on only one feature", () => {
    using app = makeChecker();
    app.write(
      "src/one/contract.ts",
      'import { send } from "../two/contract.ts"; export const post = send;',
    );
    app.write("src/two/contract.ts", 'import "../one/contract.ts"; export function send() {}');

    const report = readReport(app.check(["--json", "src/one"], 1).stdout);

    assert.deepEqual(report.issues.map(({ code }) => code).toSorted(), [
      "file_cycle",
      "public_forward",
    ]);
  });

  await it("should keep review-only checks successful and run coding rules from the start", () => {
    using app = makeChecker();
    app.write("src/search/observe.ts", "observe((item, index, list) => item);");
    app.write("src/search/filters.ts", "function select(a, b, c) {}");

    const review = app.check(["src/search/observe.ts"]);
    const full = readReport(app.check(["--json"], 1).stdout);

    assert.match(review.stdout, /Review: src\/search\/observe.ts:1:9 \[max_parameters\]/);
    assert.match(review.stdout, /Found 0 violations/);
    assert.deepEqual(full.issues, [
      { file: "src/search/filters.ts", code: "max_parameters", line: 1 },
    ]);
    assert.deepEqual(full.reviews, [
      { file: "src/search/observe.ts", code: "max_parameters", line: 1 },
    ]);
  });
});

await describe("project.ts", async () => {
  await it("should suggest the exact resolved pair only for wiring and keep all other imports private", () => {
    using app = makeChecker();
    app.write(
      "src/composition/main.ts",
      [
        'import "../catalog/service.js";',
        'import "../catalog/cache.js";',
        'import "../shipping/service.js";',
      ].join("\n"),
    );
    app.write("src/catalog/service.ts", "");
    app.write("src/catalog/cache.ts", "");
    app.write("src/shipping/service.ts", "");
    app.write("src/cart/show.ts", 'import "../catalog/service.js";');
    const pair = '{ from: "src/composition/main.ts", to: "src/catalog/service.ts" }';

    const initial = app.check([], 1);

    assert.ok(initial.stdout.includes(pair));
    assert.ok(!initial.stdout.includes('{ from: "src/cart/'));
    app.configure(
      [
        "export default { allowWiring: [",
        `  ${pair},`,
        '  { from: "src/composition/main.ts", to: "src/shipping/service.ts" },',
        '  { from: "src/cart/show.ts", to: "src/catalog/service.ts" },',
        "] };",
      ].join("\n"),
    );

    const wired = readReport(app.check(["--json"], 1).stdout);

    assert.deepEqual(wired.issues, [
      { file: "src/cart/show.ts", line: 1, code: "private_import" },
      { file: "src/composition/main.ts", line: 2, code: "private_import" },
    ]);
  });

  await it("should respect inherited permissions and strict public type settings", () => {
    using app = makeChecker();
    app.write(
      "src/composition/main.ts",
      'import "../orders/service.js";\nimport "../orders/other.js";',
    );
    app.write("src/orders/service.ts", "");
    app.write("src/orders/other.ts", "");
    app.write("src/orders/row.ts", "export interface Row {}");
    app.write(
      "src/orders/contract.ts",
      'import type { Row } from "./row.js"; export type Item = Row;',
    );

    const normal = readReport(app.check(["--json"], 1).stdout);
    assert.deepEqual(
      normal.issues.map(({ code }) => code),
      ["private_import", "private_import"],
    );

    app.write(
      "tools/architecture/team.ts",
      [
        'export default { publicTypeAliases: "forbid",',
        '  allowWiring: ({ from, to }) => from.file === "src/composition/main.ts" && to.file === "src/orders/service.ts",',
        "};",
      ].join("\n"),
    );
    app.configure('import team from "./team.ts"; export default { extends: [team] };');
    const inherited = readReport(app.check(["--json"], 1).stdout);

    assert.deepEqual(
      inherited.issues.map(({ code }) => code),
      ["private_import", "public_type_alias"],
    );
  });

  await it("keeps dynamic reviews visible in text, compact output and JSON without weakening exit codes", () => {
    using app = makeChecker();
    const file = "src/paint/preview.ts";
    const reason = "Check that the theme comes from the current build.";
    app.write(file, "[1].forEach((value, i, all) => all[i] = value);\nimport(theme);");
    const strict = readReport(app.check(["--json"], 1).stdout);
    assert.deepEqual(strict.issues, [{ file, line: 2, code: "dynamic_import" }]);
    app.configure(
      [
        'import { defineProject } from "./definitions/project.public.ts";',
        "export default defineProject({ coding: { maxParameters: 2 }, conventions: {",
        `  reviewDynamicImports: [{ file: "${file}", kind: "import", reason: "${reason}" }],`,
        "} });",
      ].join("\n"),
    );
    const standard = app.check().stdout;
    assert.match(standard, /Review: src\/paint\/preview.ts:2:1 \[dynamic_import\]/);
    assert.match(standard, /0 violations\. 1 computed load for review/);
    assert.ok(standard.includes(reason));

    app.write(
      "tools/architecture/check.ts",
      [
        'import { runChecker } from "./definitions/cli.public.ts";',
        'process.exitCode = await runChecker({ project: () => import("./project.ts"), format: "compact" });',
      ].join("\n"),
    );
    const compact = app.check().stdout;
    assert.ok(compact.includes(reason));
    assert.match(compact, /1 computed load for review\. 1 signature for review/);
    assert.doesNotMatch(compact, /preview.ts:1 /);
    assert.match(app.check(["--details"]).stdout, /preview.ts:1 \[review\]/);
    const json = JSON.parse(app.check(["--json"]).stdout);
    assert.equal(json.reviews[1].kind, "import");
    assert.equal(json.reviews[1].reason, reason);
    assert.equal(json.imports, 0);

    app.write(file, "import(first); import(second);");
    assert.equal(readReport(app.check(["--json"], 1).stdout).issues.length, 2);
    app.configure("export default { conventions: { reviewDynamicImports: true } };");
    const invalid = app.check(["--json"], 2);
    assert.equal(invalid.stdout, "");
    assert.match(invalid.stderr, /project\.ts\.conventions\.reviewDynamicImports/);
  });

  await it("should respect inherited overrides and keep non-blocking reviews separate", () => {
    using app = makeChecker();
    app.write("src/orders/workflow.public.ts", "fetch('/prices');");
    app.write("src/orders/pipe.ts", "[1].forEach((value, index, list) => list[index] = value);");
    app.configure(
      [
        "export default { extends: [{ rules: { maxParameters: 1 }, overrides: [",
        '  { files: ["**/workflow.public.ts"], rules: { globals: [{ names: ["fetch"] }] } },',
        "] }] };",
      ].join("\n"),
    );

    const report = readReport(app.check(["--json", "src/orders"], 1).stdout);

    assert.deepEqual(
      report.issues.map(({ code }) => code),
      ["restricted_global"],
    );
    assert.deepEqual(
      report.reviews?.map(({ code }) => code),
      ["max_parameters"],
    );
    assert.match(app.check(["src/orders/pipe.ts"]).stdout, /Review: src\/orders\/pipe\.ts/);
  });

  await it("should return exit 2 even when a rejected promise is supplied as a synchronous value", () => {
    using app = makeChecker();
    app.write("src/main.ts", 'import "external";');

    for (const [source, reason] of [
      ['export default Promise.reject(new Error("Async failed"));', /plain configuration object/],
      [
        'export default { restrict: () => Promise.reject(new Error("Async failed")) };',
        /callback 'restrict'/,
      ],
      ['export default { allowWiring: Promise.reject(new Error("Async failed")) };', /allowWiring/],
      [
        'export default { rules: { maxParameters: Promise.reject(new Error("Async failed")) } };',
        /maxParameters/,
      ],
      ['export default { broken: Promise.reject(new Error("Async failed")) };', /broken/],
    ] as const) {
      app.configure(source);
      const result = app.check(["--json"], 2);

      assert.equal(result.stdout, "");
      assert.match(result.stderr, reason);
      assert.doesNotMatch(result.stderr, /Async failed/);
    }
  });

  await it("should trace outgoing resolutions separately from the affected files and issues", () => {
    using app = makeChecker();
    app.write("src/orders/use.ts", 'import "catalog/service";\nimport type { T } from "lib";');
    app.write("src/catalog/service.ts", 'import "other";');
    app.write("tsconfig.json", JSON.stringify({ compilerOptions: { baseUrl: "src" } }));

    const trace = ["--trace-imports", "src/orders"];
    const plain = JSON.parse(app.check(["--explain", "--json"]).stdout);
    assert.equal("dependencies" in plain, false);
    const external = JSON.parse(app.check(["--json", ...trace]).stdout);
    assert.equal("sources" in external, false);
    assert.equal(external.imports, 3);
    assert.deepEqual(
      external.dependencies.map(
        (d: { phase: string; resolution: string; target: string | null }) => [
          d.phase,
          d.resolution,
          d.target,
        ],
      ),
      [
        ["runtime", "external", null],
        ["type", "external", null],
      ],
    );
    assert.match(
      app.check(trace).stdout,
      /\[runtime\/external\] "catalog\/service" -> \(no project file\)/,
    );

    app.write(
      "tsconfig.json",
      JSON.stringify({ compilerOptions: { paths: { "catalog/*": ["./src/catalog/*"] } } }),
    );
    const mapped = JSON.parse(app.check(["--explain", "--json", ...trace], 1).stdout);
    assert.equal(mapped.dependencies[0].target, "src/catalog/service.ts");
    assert.equal(mapped.dependencies[0].resolution, "source");
    assert.equal(mapped.sources.length, 1);
    assert.equal(mapped.issues[0].code, "private_import");
    assert.match(
      app.check(trace, 1).stdout,
      /use\.ts:1:\d+ \[runtime\/source\] "catalog\/service" -> src\/catalog\/service\.ts/,
    );
    const inbound = JSON.parse(app.check(["--json", "--trace-imports", "src/catalog"], 1).stdout);
    assert.deepEqual(inbound.issues, mapped.issues);
    assert.equal(inbound.dependencies.length, 1);
    assert.equal(inbound.dependencies[0].specifier, "other");
    const discovery = JSON.parse(app.check(["--json", "--discover", "--trace-imports"]).stdout);
    assert.equal(discovery.dependencies.length, 3);
    assert.deepEqual(discovery.issues, mapped.issues);
  });

  await it("should locate a misspelled file exception in the local project", () => {
    using app = makeChecker();
    app.configure(
      [
        'import { files } from "./definitions/selectors.public.ts";',
        'files({ except: ["src/start.ts", { basname: "storage.ts" }] });',
        "export default {};",
      ].join("\n"),
    );
    const result = app.check(["--json"], 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /project\.ts.*basname.*basename[\s\S]*except\[1\]/);
  });

  await it("should reject invalid policies before reading broken application source", () => {
    using app = makeChecker();
    app.write("src/main.ts", "invalid = ;");

    for (const [source, reason] of [
      ["export const config = {};", /export default/],
      ["export default {", /Cannot load project\.ts/],
      ["export default Promise.resolve({});", /plain configuration object/],
      ['export default { extends: ["./preset.mjs"] };', /extends.*plain configuration object/],
      ["export default { root: '.' };", /root/],
      ["export default { files: [] };", /files/],
      ["export default { scope: ['src'] };", /scope/],
      [
        "export default { overrides: [{ files: ['**'], rules: { maxParameter: 4 } }] };",
        /project\.ts\.overrides\[0\]\.rules\.maxParameter/,
      ],
      [
        "export default { extends: [{ rules: { imports: [{ target: async () => true, message: 'Test' }] } }] };",
        /project\.ts\.extends\[0\]\.rules\.imports\[0\]\.target.*synchronous/,
      ],
      ["export default { allowWiring: async () => false };", /synchronous/],
      [
        "export default { allowWiring: [{ from: 'a.ts', to: 'src/*.ts' }] };",
        /allowWiring\[0\]\.to/,
      ],
    ] as const) {
      app.configure(source);
      const result = app.check(["--json"], 2);

      assert.equal(result.stdout, "");
      assert.match(result.stderr, /project\.ts/);
      assert.match(result.stderr, reason);
    }
  });
});
