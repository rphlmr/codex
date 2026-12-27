import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempDisposableSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { z } from "zod";

import type { Discovery } from "../adoption/contract.ts";
import type { Checked } from "../engine/config/contract.ts";
import type { BoundaryIssue, Issue, Review } from "../engine/model/contract.ts";
import type { Binding } from "./inspection.ts";
import type { Rule, RuleSet } from "./rules.public.ts";
import { parseDefinition } from "../engine/config/validation.public.ts";
import { issueCodes } from "../engine/model/contract.ts";
import { AdoptionSchema, checkChange, sourceEdit } from "./adoption.ts";
import {
  PackageNameSchema,
  ProjectPathSchema,
  ResolutionSchema,
  SourceFileSchema,
  assertRecord,
} from "./contract.ts";
import { gitFixture, inspectBoundRule, inspectInventory } from "./inspection.ts";
import { defineProject, type Project } from "./project.public.ts";

type Files = Readonly<Record<string, string>>;
type Examples<Example> = readonly [Example, ...Example[]];

interface Expected {
  readonly file: string;
  readonly line: number;
  /** A missing or private dependency must be intentional in a negative example. */
  readonly boundary?: BoundaryIssue["code"];
}

interface Cases<Finding> {
  /** A static Git project supplies this automatically. Set this for a factory that reads Git. */
  readonly inventory?: "git";
  readonly scope?: readonly string[];
  readonly valid: Examples<Files>;
  readonly invalid: Examples<{ readonly files: Files; readonly at: Examples<Finding> }>;
}

interface RuleCases<Id extends string> extends Cases<Expected> {
  readonly id: Id;
  /** Use the project's real layout, inventory and rule order in every fixture. */
  readonly project?: Project;
}

interface ProjectFinding extends Expected {
  readonly code: Issue["code"];
  readonly ruleId?: string;
}

type ReviewSite = Pick<Review, "file" | "line" | "code">;

interface ProjectCases extends Cases<ProjectFinding> {
  readonly name: string;
  /** Expect these reviews and no violations. An ordinary valid example requires a clean report. */
  readonly review?: Examples<{ readonly files: Files; readonly at: Examples<ReviewSite> }>;
}

const ExampleFilesSchema = z.record(ProjectPathSchema, z.string());
const ExampleSiteSchema = z.strictObject({
  file: SourceFileSchema,
  line: z.int().positive(),
});
const FailureSiteSchema = ExampleSiteSchema.extend({
  boundary: z
    .enum(issueCodes)
    .exclude([
      "restricted_import",
      "restricted_global",
      "private_entry",
      "missing_registration",
      "source_path",
      "lint_disable",
      "max_parameters",
      "explicit_members",
    ])
    .exactOptional(),
});
const FindingSiteSchema = FailureSiteSchema.extend({
  code: z.enum(issueCodes),
  ruleId: z.string().min(1).exactOptional(),
});
const ReviewSiteSchema = ExampleSiteSchema.extend({
  code: z.enum(["dynamic_import", "max_parameters"]),
});

function examplesAt(site: z.ZodType) {
  return z.array(z.strictObject({ files: ExampleFilesSchema, at: z.array(site).min(1) })).min(1);
}

const ExamplesSchema = z.strictObject({
  inventory: z.literal("git").exactOptional(),
  scope: z.array(z.string()).exactOptional(),
  valid: z.array(ExampleFilesSchema).min(1),
});
const RuleCasesSchema = ExamplesSchema.extend({
  id: z.string().min(1),
  project: z
    .custom<Project>(
      (value) =>
        typeof value === "object" && value !== null && Object.hasOwn(value, inspectBoundRule),
      "Pass the original project returned by defineProject, or omit project for an isolated test.",
    )
    .exactOptional(),
  invalid: examplesAt(FailureSiteSchema),
});
const ProjectCasesSchema = ExamplesSchema.extend({
  name: z.string().trim().min(1),
  invalid: examplesAt(FindingSiteSchema),
  review: examplesAt(ReviewSiteSchema).exactOptional(),
});

const codes = {
  "forbid-import": "restricted_import",
  "forbid-global": "restricted_global",
  "keep-private": "private_entry",
  "require-registration": "missing_registration",
} satisfies Record<Rule["kind"], Issue["code"]>;

function describeIssue(issue: Issue) {
  const { file, line, code } = issue;

  return {
    file,
    line,
    code,
    ...("ruleId" in issue ? { ruleId: issue.ruleId } : {}),
    ...("boundary" in issue && issue.boundary ? { boundary: issue.boundary.code } : {}),
  };
}

function writeFixture(root: string, files: Files) {
  for (const [file, text] of Object.entries(files)) {
    const path = parseDefinition(ProjectPathSchema, file);

    if (path.toLowerCase().split("/").includes(".git")) {
      throw new Error(`Use a project file outside Git metadata for "${file}".`);
    }

    const destination = join(root, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, text, { flag: "wx" });
  }
}

const FixtureSchema = z.strictObject({
  files: z.record(z.string(), z.string()),
  inventory: z.literal("git").exactOptional(),
  dependencies: z.array(PackageNameSchema).readonly().default([]),
  root: z.string().min(1).default("."),
});

/** Create a disposable checkout for assertions beyond testRule and testProject. Use with `using`. */
export function createFixture(input: z.input<typeof FixtureSchema>) {
  const { files, inventory, root, dependencies } = parseDefinition(FixtureSchema, input);
  const fixture = mkdtempDisposableSync(join(tmpdir(), "architecture-rule-"));

  try {
    const directory = realpathSync(fixture.path);

    if (inventory === "git") {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
      );
      execFileSync("git", ["init", "--quiet"], { cwd: directory, env });
    }

    writeFixture(directory, files);

    for (const name of dependencies) {
      const target = join(directory, "node_modules", name);
      mkdirSync(dirname(target), { recursive: true });
      symlinkSync(realpathSync(join(root, "node_modules", name)), target, "junction");
    }

    return { root: directory, [Symbol.dispose]: () => fixture.remove() };
  } catch (cause) {
    fixture.remove();
    throw cause;
  }
}

/**
 * Test a rule with the actual resolver, using temporary source files. A case must match every finding.
 * Passing a project also checks that the rule is active and has priority in the real configuration.
 */
export function testRule<const Group extends RuleSet, Keys extends string = never>(
  rules: Group,
  cases: Checked<RuleCases<keyof Group & string>, Keys>,
) {
  assertRecord(cases, "testRule");
  parseDefinition(RuleCasesSchema, cases);
  const rule = rules[cases.id];

  if (!Object.hasOwn(rules, cases.id) || !rule) {
    throw new Error(`Unknown rule "${cases.id}". Use an id from this rule group.`);
  }

  const code = codes[rule.kind];
  const project = cases.project ?? defineProject({ rules: [{ [cases.id]: rule }] });

  runCases<Expected>({
    project,
    binding: { id: cases.id, rule },
    name: cases.id,
    cases,
    expected: (site) => ({ ...site, code, ruleId: cases.id }),
  });
}

/** Test built-in checks, startup permissions or interactions between multiple named rules. */
export function testProject<Keys extends string = never>(
  project: Project,
  cases: Checked<ProjectCases, Keys>,
) {
  assertRecord(cases, "testProject");
  parseDefinition(ProjectCasesSchema, cases);
  runCases<ProjectFinding>({ project, name: cases.name, cases, expected: (site) => site });
}

/**
 * Test independent edits to real sources before adopting a baseline. Each case sees the
 * project's inventory, compiler options and installed workspaces. No edit reaches disk.
 */
export function testAdoption<Keys extends string = never>(
  project: Project,
  input: Checked<z.input<typeof AdoptionSchema>, Keys>,
) {
  assertRecord(input, "testAdoption");
  const { name, root, cases } = parseDefinition(AdoptionSchema, input);
  if (!project || !Object.hasOwn(project, inspectBoundRule)) {
    throw new Error("Pass the original project returned by defineProject to testAdoption.");
  }

  const scan = { project, mode: "baseline" as const, options: { root: root ?? process.cwd() } };
  void describe(name, () => {
    let original: Discovery;
    before(() => {
      original = inspectInventory(scan);
    });

    for (const [index, change] of cases.entries()) {
      const { expect, file } = change;
      const action =
        "allow" in expect
          ? "allow"
          : "reject" in expect
            ? `reject ${expect.reject.code}`
            : `repair ${expect.repair.code}`;
      void it(`${index + 1}. ${change.name ?? action} in ${file}`, () => {
        const after = inspectInventory({ ...scan, edit: sourceEdit(change) });
        checkChange({ change, before: original, after });
      });
    }
  });
}

function fixtureFor(project: Project, inventory: "git" | undefined) {
  return inventory || project[gitFixture] ? { inventory: "git" as const } : {};
}

const ExpectedSourceSchema = z.strictObject({
  owner: ProjectPathSchema.nullable(),
  role: z.enum(["entry", "internal", "test", "support"]).exactOptional(),
  usage: z.enum(["production", "tool"]).exactOptional(),
  workspace: z
    .union([z.literal(""), ProjectPathSchema])
    .nullable()
    .exactOptional(),
  composition: ProjectPathSchema.nullable().exactOptional(),
});

const sourceFields = ExpectedSourceSchema.keyof().options;

const ExpectedImportSchema = z.strictObject({
  file: SourceFileSchema,
  specifier: z.string(),
  phase: z.enum(["runtime", "type"]),
  resolution: ResolutionSchema,
  target: z.string().min(1).nullable(),
});

type ExpectedImport = z.output<typeof ExpectedImportSchema>;

function checkImports(actual: readonly ExpectedImport[], expected: readonly ExpectedImport[]) {
  const key = ({ file, specifier }: ExpectedImport) => JSON.stringify([file, specifier]);
  const observed = Map.groupBy(actual, key);
  const describeImport = ({ phase, resolution, target }: ExpectedImport) =>
    `${phase}/${resolution} -> ${JSON.stringify(target)}`;

  for (const [source, imports] of Map.groupBy(expected, key)) {
    const found = (observed.get(source) ?? []).map(describeImport).toSorted();
    const required = imports.map(describeImport).toSorted();

    assert.deepEqual(
      found,
      required,
      `Unexpected import ${source}. Expected ${JSON.stringify(required)}, got ${JSON.stringify(found)}. Check --trace-imports and the fixture's tsconfig.json.`,
    );
  }
}

const LayoutCaseSchema = z.strictObject({
  name: z.string().trim().min(1),
  inventory: z.literal("git").exactOptional(),
  files: z.record(z.string(), z.string()).exactOptional(),
  imports: z.array(ExpectedImportSchema).min(1).readonly().exactOptional(),
  expect: z
    .record(SourceFileSchema, ExpectedSourceSchema)
    .refine((sources) => Object.keys(sources).length > 0, "Provide at least one source to check."),
});

/**
 * Check the actual project's source classifications. Every expected path creates an empty source.
 * Supply extra markers, package manifests or source contents in files. For every listed file and
 * specifier, imports must describe all resolutions, including duplicates. Use testProject for findings.
 */
export function testLayout<Keys extends string = never>(
  project: Project,
  input: Checked<z.input<typeof LayoutCaseSchema>, Keys>,
) {
  const { name, inventory, files, expect, imports } = parseDefinition(LayoutCaseSchema, input);

  void it(name, () => {
    const sources = Object.fromEntries(Object.keys(expect).map((file) => [file, ""]));
    using fixture = createFixture({
      files: { ...sources, ...files },
      ...fixtureFor(project, inventory),
    });
    const report = project.inspect({ root: fixture.root });
    const indexed = new Map(report.sources.map((source) => [source.file, source]));

    for (const [file, expected] of Object.entries(expect)) {
      const source = indexed.get(file);
      assert.ok(
        source,
        `Missing ${file} from the project inventory. Check exclusions and discovery.`,
      );

      for (const field of sourceFields) {
        if (!Object.hasOwn(expected, field)) continue;
        assert.equal(
          source[field],
          expected[field],
          `Unexpected ${field} for ${file}. Expected ${JSON.stringify(expected[field])}, got ${JSON.stringify(source[field])}. Check layout in project.ts.`,
        );
      }
    }

    if (imports) {
      checkImports(report.dependencies, imports);
    }
  });
}

function runCases<Finding>({
  project,
  binding,
  name,
  cases,
  expected,
}: {
  project: Project;
  binding?: Binding;
  name: string;
  cases: Cases<Finding> & Pick<ProjectCases, "review">;
  expected: (site: Finding) => ProjectFinding;
}) {
  if (!name || !cases.valid.length || !cases.invalid.length) {
    throw new Error(`Provide a name, a valid example and an invalid example for "${name}".`);
  }

  function check(
    files: Files,
    findings: { issues?: readonly Finding[]; reviews?: readonly ReviewSite[] },
  ) {
    using fixture = createFixture({ files, ...fixtureFor(project, cases.inventory) });
    const result = project[inspectBoundRule](
      { root: fixture.root, scope: cases.scope ?? [] },
      { binding },
    );

    assert.deepEqual(
      result.reviews.map(({ file, line, code }) => ({ file, line, code })),
      findings.reviews ?? [],
    );
    assert.deepEqual(result.issues.map(describeIssue), (findings.issues ?? []).map(expected));
  }

  // Register all examples synchronously. The Node test runner owns their completion and failures.
  void describe(name, () => {
    for (const [index, files] of cases.valid.entries()) {
      void it(`accepts example ${index + 1}`, () => check(files, {}));
    }

    for (const [index, { files, at }] of (cases.review ?? []).entries()) {
      void it(`requests review for example ${index + 1}`, () => {
        assert.ok(at.length, "Provide at least one expected review.");
        check(files, { reviews: at });
      });
    }

    for (const [index, { files, at }] of cases.invalid.entries()) {
      void it(`rejects example ${index + 1}`, () => {
        assert.ok(at.length, "Provide at least one expected diagnostic.");
        check(files, { issues: at });
      });
    }
  });
}
