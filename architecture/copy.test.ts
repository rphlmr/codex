import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, symlinkSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { API } from "typescript/sync";

import { makeConsumer } from "./test/consumer/fixture.ts";
import { makeWorkspace } from "./test/project/fixture.ts";

const directory = "tools/architecture";
const policy = `${directory}/project.ts`;

await describe("copying the checker", async () => {
  await it("should copy only the checker and preserve existing files and all later local edits", () => {
    using app = makeConsumer();
    const manifest = app.read("package.json");
    app.write("tools/read.ts", "export const total = 100;");
    app.write("tsconfig.json", "{}");

    assert.match(app.copy().stdout, /project\.ts/);

    const files = readdirSync(join(app.root, directory), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) =>
        relative(join(app.root, directory), join(entry.parentPath, entry.name)).replaceAll(
          "\\",
          "/",
        ),
      );

    assert.ok(files.includes("check.ts"));
    assert.ok(files.includes("project.ts"));
    assert.ok(files.includes("tsconfig.json"));
    assert.ok(files.includes("README.md"));
    assert.ok(files.includes("DECISIONS.md"));
    assert.ok(files.includes("ADOPTION.md"));
    assert.ok(files.includes("AUTHORING.md"));
    assert.ok(files.includes("SELECTORS.md"));
    assert.ok(files.includes("VERIFICATION.md"));
    const examples = readdirSync(join(import.meta.dirname, "src/examples"))
      .filter((name) => name.endsWith(".ts"))
      .map((name) => `examples/${name}`);
    assert.deepEqual(
      files.filter((file) => file.startsWith("examples/")).toSorted(),
      examples.toSorted(),
    );
    assert.ok(files.includes("definitions/rules.public.ts"));
    assert.ok(
      files.every(
        (file) =>
          file === "README.md" ||
          file === "DECISIONS.md" ||
          file === "ADOPTION.md" ||
          file === "AUTHORING.md" ||
          file === "SELECTORS.md" ||
          file === "VERIFICATION.md" ||
          file === "tsconfig.json" ||
          (file.endsWith(".ts") && (!file.endsWith(".test.ts") || file.startsWith("examples/"))),
      ),
    );
    assert.equal(app.read("package.json"), manifest);
    assert.equal(app.read("tools/read.ts"), "export const total = 100;");
    assert.equal(app.read("tsconfig.json"), "{}");

    app.configure("export default { featuresIn: ['client/views'] };");
    app.write(`${directory}/engine/analyze.ts`, "export const custom = true;");

    assert.match(app.copy(2).stderr, /already exists/);
    assert.equal(app.read(policy), "export default { featuresIn: ['client/views'] };");
    assert.equal(app.read(`${directory}/engine/analyze.ts`), "export const custom = true;");
  });

  await it("should isolate tool dependencies without upgrading a CommonJS application's compiler", () => {
    using app = makeConsumer();
    const host = JSON.stringify({
      type: "commonjs",
      private: true,
      devDependencies: { typescript: "5.5.4" },
    });
    app.write("package.json", host);
    app.write("package-lock.json", "{}");
    app.write("src/cart/item.ts", 'import "../catalog/query.js";');
    app.write("src/catalog/query.ts", "export const total = 1;");
    const copy = app.copy(0, ["--isolate-deps"]);
    assert.match(copy.stdout, /--discover/);
    assert.match(copy.stdout, /application's dependencies.*npm ci --prefix/);
    assert.match(copy.stdout, /npm ci --prefix tools\/architecture/);
    const local = JSON.parse(app.read(`${directory}/package.json`));
    assert.equal(local.private, true);
    assert.equal(local.type, "module");
    assert.equal(local.scripts, undefined);
    assert.deepEqual(Object.keys(local.devDependencies).toSorted(), [
      "@types/node",
      "typescript",
      "zod",
    ]);
    assert.equal(local.devDependencies.typescript, "7.1.2");
    assert.equal(app.read(`${directory}/.gitignore`), "node_modules/\n");
    app.runNpm([
      "ci",
      "--prefix",
      directory,
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--prefer-offline",
    ]);
    app.run({ args: [`${directory}/node_modules/typescript/bin/tsc`, "-p", directory] });
    const discovery = JSON.parse(app.check(["--discover", "--json"]).stdout);
    assert.equal(discovery.files, 2);
    assert.equal(discovery.issues[0].code, "private_import");
    app.check(["--baseline", "init"]);
    app.check(["--ratchet"]);
    assert.equal(app.read("package.json"), host);
    assert.equal(app.read("package-lock.json"), "{}");
    assert.match(app.copy(2, ["--isolate-deps"]).stderr, /already exists/);
  });

  await it("should refuse a symbolic link at either destination level", () => {
    for (const link of ["tools", directory]) {
      using app = makeConsumer();
      const neighbor = join(app.root, "neighbor");
      mkdirSync(neighbor);

      if (link === directory) {
        mkdirSync(join(app.root, "tools"));
      }

      symlinkSync(neighbor, join(app.root, link), "junction");

      assert.match(app.copy(2).stderr, /already exists|Expected a directory/);
      assert.deepEqual(readdirSync(neighbor), []);
    }
  });

  await it("should exercise the copied sources, local policy and typed API in a fresh storefront", () => {
    using app = makeConsumer();
    app.installDependencies();
    app.copy();
    app.runNpm(["pkg", "set", "scripts.check:architecture=node tools/architecture/check.ts"]);
    const main = "src/composition/main.ts";
    const cart = "src/cart/contract.ts";
    const pair = '{ from: "src/composition/main.ts", to: "src/catalog/service.ts" }';

    assert.match(app.check([], 2).stderr, /No implementation files/);
    app.copyExample();

    assert.ok(app.check([], 1).stdout.includes(pair));
    const local = app.read(policy).replace(`// ${pair}`, pair);
    app.configure(local);
    const clean = app.runNpm(["run", "--silent", "check:architecture", "--", "--json"]);

    assert.deepEqual(JSON.parse(clean.stdout), { files: 5, imports: 5, issues: [] });
    assert.equal(app.run({ args: [main] }).stdout, "250");

    // An illicit type import changes the boundary without changing runtime behavior.
    const contract = app.read(cart);
    app.write(
      cart,
      contract.replace(
        'import type { Catalog } from "../catalog/contract.ts";',
        'import type { createCatalogService } from "../catalog/service.ts";\n' +
          "type Catalog = ReturnType<typeof createCatalogService>;",
      ),
    );
    const denied = JSON.parse(app.check(["--json", "src/catalog"], 1).stdout);

    assert.equal(app.run({ args: [main] }).stdout, "250");
    assert.equal(denied.issues.length, 1);
    assert.equal(denied.issues[0].file, cart);
    assert.equal(denied.issues[0].code, "private_import");
    assert.equal(denied.issues[0].target, "src/catalog/service.ts");
    assert.equal(denied.issues[0].remedy, "use_contract");

    app.write(cart, contract);
    const price = "src/cart/price.ts";
    app.write(
      price,
      "export function price(unit, quantity, discount) { return unit * quantity - discount; }",
    );

    assert.match(app.check([], 1).stdout, /\[max_parameters\] price takes 3 parameters/);
    app.write(price, "[1].forEach((value, index, list) => list[index] = value);");
    assert.match(app.check().stdout, /Review: src\/cart\/price.ts/);
    app.write(price, 'export const load = () => fetch("/prices");');
    app.write(
      `${directory}/cart.ts`,
      [
        'import { defineRules } from "./definitions/rules.public.ts";',
        'import { files } from "./definitions/selectors.public.ts";',
        'export const cart = defineRules({ "cart/no-requests": {',
        '  kind: "forbid-global", from: files({ under: "src/cart" }),',
        '  names: ["fetch"], message: "Use the catalog supplied to the cart."',
        "} });",
      ].join("\n"),
    );
    app.configure(
      `import { cart } from "./cart.ts";\n${local.replace("rules: [],", "rules: [cart],")}`,
    );
    app.write(
      `${directory}/report.ts`,
      [
        'import project from "./project.ts";',
        'const report = project.inspect({ scope: ["src/cart"] });',
        "console.log(JSON.stringify({ issues: report.issues, files: report.sources.length }));",
      ].join("\n"),
    );

    const typecheck = ["node_modules/typescript/bin/tsc", "-p", directory];
    app.run({ args: typecheck });
    app.run({ args: ["--test", `${directory}/examples/*.test.ts`] });
    const report = JSON.parse(app.run({ args: [`${directory}/report.ts`] }).stdout);
    const cli = JSON.parse(app.check(["--json", "src/cart"], 1).stdout);

    assert.deepEqual(report.issues, cli.issues);
    assert.equal(report.files, 6);
    assert.equal(report.issues.length, 1);
    assert.equal(report.issues[0].code, "restricted_global");
    assert.equal(report.issues[0].ruleId, "cart/no-requests");
    assert.match(report.issues[0].message, /Use the catalog supplied to the cart/);
    app.write(
      price,
      "export function price(input: { unit: number; quantity: number }) { return input.unit * input.quantity; }",
    );
    assert.match(app.check().stdout, /Found 0 violations/);

    app.configure(
      [
        'import type { Architecture } from "./engine/config/contract.ts";',
        "export default { rules: { maxParameter: 3 } } satisfies Architecture;",
        'const badRun = { extends: [{ scope: ["src"] }] } satisfies Architecture;',
        'const badScope = { overrides: [{ files: ["**"], rules: { registries: [] } }] } satisfies Architecture;',
        "const badPermission = { allowWiring: async () => false } satisfies Architecture;",
        'const badPair = { allowWiring: [{ from: "src/start.ts" }] } satisfies Architecture;',
        "export { badRun, badScope, badPermission, badPair };",
      ].join("\n"),
    );
    const errors = app.run({ args: typecheck, exit: 2 }).stdout;

    for (const line of [2, 3, 4, 5, 6]) {
      assert.ok(errors.includes(`project.ts(${line},`), errors);
    }

    const invalid = app.check(["--json"], 2);
    assert.equal(invalid.stdout, "");
    assert.match(invalid.stderr, /project\.ts\.rules\.maxParameter/);
  });

  await it("suggests the right fields, rule kinds, phases and local ids while editing a copy", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();

    const root = join(app.root, directory);
    const rules = join(root, "examples/orders.ts");
    const test = join(root, "examples/orders.test.ts");
    const project = join(root, "project.ts");
    const partial = [
      'import { defineRules } from "../definitions/rules.public.ts";',
      'import { files, imports } from "../definitions/selectors.public.ts";',
      'import { testRule } from "../definitions/testing.public.ts";',
      "export const orders = defineRules({",
      '  "orders/no-direct-disk": { kind: "" },',
      '  "orders/requests": { kind: "forbid-import",  },',
      '  "orders/clock": { kind: "forbid-global",  },',
      '  "orders/registration": { kind: "require-registration",  },',
      '  "orders/runtime": { kind: "forbid-import", phase: "" },',
      "});",
      'const local = defineRules("forbid-import", { "orders/storage": {  } });',
      'testRule(local, { id: "" });',
      'import { testAdoption, testLayout } from "../definitions/testing.public.ts";',
      'import project from "../project.ts";',
      "testRule(local, {  });",
      "testLayout(project, {  });",
      "testAdoption(project, {  });",
      'testAdoption(project, { cases: [{  }, { replace: ["a","b"], expect: {  } }] });',
      'testAdoption(project, { cases: [{ expect: { reject: { code: "" } } }] });',
      'testAdoption(project, { cases: [{ expect: { reject: { code: "restricted_import",  } } }] });',
      'testAdoption(project, { cases: [{ expect: { allow: { phase: "" } } }] });',
      'testLayout(project, { imports: [{  }, { resolution: "" }] });',
      "files({  });",
      'files({ role: "" });',
      "imports({  });",
      "imports({ anyOf: [{  }] });",
      'imports({ except: [{ resolution: "" }] });',
      'imports({ owner: "" });',
      'import { restrictImports } from "../definitions/rules.public.ts";',
      'import { defineMessages } from "../definitions/messages.public.ts";',
      'import { testConsumer } from "../verification/consumer.public.ts";',
      'import { testDeclarations } from "../verification/declarations.public.ts";',
      'import { definePortableModule } from "../definitions/portable.public.ts";',
      'const kernel = definePortableModule({ files: ["src/index.ts"] });',
      'const ports = restrictImports({ under: "src" }, { "io/direct": {  } });',
      'testRule(ports, { id: "" });',
      'defineMessages({ private_import: ({  }) => "Advice" });',
      'testConsumer(kernel, { runtime: "" });',
      "testDeclarations({  });",
      'defineRules("require-registration", { "io/register": { when: "" } });',
    ];
    app.write(`${directory}/examples/orders.ts`, partial.join("\n"));
    app.write(
      `${directory}/examples/orders.test.ts`,
      app.read(`${directory}/examples/orders.test.ts`).replace("orders/no-direct-disk", ""),
    );
    app.configure(
      [
        'import { defineProject } from "./definitions/project.public.ts";',
        "defineProject({  });",
        "defineProject({ conventions: {  } });",
        'defineProject({ conventions: { publicTypeAliases: "", allowReexports: [{  }] } });',
        'defineProject({ conventions: { reviewDynamicImports: [{  }, { kind: "" }] } });',
        "defineProject({ layout: {  } });",
        'defineProject({ layout: { rootWorkspace: "", production: "all", publicEntries: "", ownership: [{ under: "src", by: "" }], composition: [] } });',
        'defineProject({ layout: { ownership: [{ under: "api", by: "layer",  }] } });',
        'defineProject({ layout: { ownership: [{ under: "lib", by: "folder",  }] } });',
        'defineProject({ layout: { ownership: [{ by: "feature",  }] } });',
        'export default defineProject({ inventory: { source: "git" }, rules: ({  }) => [], coding: {  } });',
      ].join("\n"),
    );

    using api = new API({ cwd: root, runExternalCode: false });
    using snapshot = api.createSnapshot({ openFiles: [rules, test, project] });

    for (const [file, marker, expected] of [
      [
        rules,
        'kind: "',
        ["forbid-import", "forbid-global", "keep-private", "require-registration"],
      ],
      [rules, 'kind: "forbid-import", ', ["from", "target", "members", "message"]],
      [rules, 'kind: "forbid-global", ', ["from", "names", "message"]],
      [rules, 'kind: "require-registration", ', ["registry", "target", "message"]],
      [rules, 'phase: "', ["runtime", "type"]],
      [rules, '"orders/storage": { ', ["from", "target", "members", "message", "phase"]],
      [rules, 'testRule(local, { id: "', ["orders/storage"]],
      [rules, "testRule(local, { ", ["id", "project", "scope", "valid", "invalid"]],
      [rules, "testLayout(project, { ", ["name", "files", "expect", "imports"]],
      [rules, "testAdoption(project, { ", ["name", "root", "cases"]],
      [rules, "testAdoption(project, { cases: [{ ", ["file", "replace", "append", "expect"]],
      [rules, 'replace: ["a","b"], expect: { ', ["allow", "reject", "repair"]],
      [rules, 'reject: { code: "', ["restricted_import", "lint_disable", "private_import"]],
      [rules, 'reject: { code: "restricted_import", ', ["ruleId", "target", "phase"]],
      [rules, 'allow: { phase: "', ["type", "runtime"]],
      [rules, "imports: [{ ", ["file", "specifier", "phase", "target", "resolution"]],
      [
        rules,
        'imports: [{  }, { resolution: "',
        ["source", "external", "missing", "package_export"],
      ],
      [rules, "files({ ", ["under", "role", "only", "except", "basename", "endsWith"]],
      [rules, 'files({ role: "', ["entry", "internal", "test", "support"]],
      [rules, "imports({ ", ["from", "to", "packages", "anyOf", "except", "targetPath"]],
      [rules, "anyOf: [{ ", ["from", "to", "phase", "specifier", "resolution"]],
      [rules, 'except: [{ resolution: "', ["source", "package_export", "missing", "external"]],
      [rules, 'imports({ owner: "', ["same", "different"]],
      [rules, '"io/direct": { ', ["except", "target", "members", "message"]],
      [rules, 'testRule(ports, { id: "', ["io/direct"]],
      [rules, "private_import: ({ ", ["issue", "from", "to", "dependency", "direct", "ambiguous"]],
      [rules, 'testConsumer(kernel, { runtime: "', ["node", "tsx"]],
      [rules, "testDeclarations({ ", ["entries", "allowPackages", "root"]],
      [rules, 'when: "', ["registry-exists"]],
      [project, "rules: ({ ", ["inLayer", "markedOwners"]],
      [project, "defineProject({ ", ["layout", "conventions", "rules", "inventory", "allowWiring"]],
      [project, "conventions: { ", ["publicTypeAliases", "allowReexports", "reviewDynamicImports"]],
      [project, 'publicTypeAliases: "', ["allow", "forbid"]],
      [project, "allowReexports: [{ ", ["entry", "from", "members"]],
      [project, "reviewDynamicImports: [{ ", ["file", "kind", "reason"]],
      [project, 'reviewDynamicImports: [{  }, { kind: "', ["import", "require"]],
      [
        project,
        "layout: { ",
        ["rootWorkspace", "production", "publicEntries", "ownership", "composition", "extend"],
      ],
      [project, 'rootWorkspace: "', ["package", "container"]],
      [project, 'publicEntries: "', ["standard", "public-only"]],
      [project, 'by: "', ["feature", "folder", "layer"]],
      [project, 'by: "folder", ', ["groups", "stopAt"]],
      [project, 'by: "layer", ', ["layers", "standalone"]],
      [project, 'by: "feature", ', ["under"]],
      [test, 'id: "', ["orders/no-direct-disk", "orders/registration"]],
      [project, "coding: { ", ["maxParameters", "noLintDisable", "kebabCasePaths"]],
    ] as const) {
      const source = app.read(relative(app.root, file));
      const position = source.indexOf(marker);
      assert.notEqual(position, -1, marker);
      const active = snapshot.getDefaultProjectForFile(file);
      assert.ok(active, file);
      const completions = active.languageService.getCompletionsAtPosition(
        file,
        position + marker.length,
      );
      const fields = completions?.entries.map((entry) => entry.name.replace(/\?$/, "")) ?? [];

      if (marker === "defineProject({ ") {
        assert.deepEqual(
          fields.filter((name) =>
            [
              "featuresIn",
              "owner",
              "ownership",
              "isTool",
              "isPublicFile",
              "rootWorkspace",
              "wireServicesIn",
            ].includes(name),
          ),
          [],
        );
      }

      if (marker.startsWith('by: "') && marker.endsWith(", ")) {
        const options = fields.filter((name) =>
          ["groups", "stopAt", "layers", "standalone"].includes(name),
        );
        assert.deepEqual(
          options.filter((name) => !expected.some((key) => key === name)),
          [],
          marker,
        );
      }

      for (const key of expected) {
        assert.ok(
          fields.includes(key),
          `Expected ${key} after ${marker}. Received ${fields.join(", ")}.`,
        );
      }
    }
  });

  await it("typechecks rule definitions and their test cases in the copied project", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();

    app.write(
      `${directory}/rules/invalid.test.ts`,
      [
        'import { defineProject } from "../definitions/project.public.ts";',
        'import { defineRules } from "../definitions/rules.public.ts";',
        'import { testRule } from "../definitions/testing.public.ts";',
        'import { defineWiring } from "../definitions/wiring.public.ts";',
        'const rules = defineRules({ "cart/no-fs": { kind: "forbid-import", target: "fs", message: "Use storage." } });',
        'const examples = { valid: [{}], invalid: [{ files: {}, at: [{ file: "src/cart/use.ts", line: 1 }] }] } as const;',
        'defineRules({ bad: { kind: "forbid-import", target: "fs", member: ["read"], message: "Use storage." } });',
        'defineRules({ bad: { kind: "require-registration", target: "fs", message: "Load it." } });',
        'defineRules({ bad: { kind: "forbid-global", names: ["fetch"] } });',
        'defineRules({ bad: { kind: "keep-private", from: async () => true, message: "Keep it local." } });',
        "defineProject({ coding: { maxParameter: 2 } });",
        "defineProject(async () => ({ rules: [rules] }));",
        'defineWiring([{ from: "src/composition/main.ts" }]);',
        'testRule(rules, { ...examples, id: "cart/not-registered" });',
        'testRule(rules, { ...examples, id: "cart/no-fs", invalid: [] });',
        'testRule(rules, { ...examples, id: "cart/no-fs" });',
        'import { anyFile, files, imports } from "../definitions/selectors.public.ts";',
        'const cart = defineRules("forbid-import", { "cart/no-io": { target: imports({ packages: ["fs"] }), message: ({ from }) => from.file } });',
        'testRule(cart, { ...examples, id: "cart/no-io" });',
        'testRule(cart, { ...examples, id: "cart/typo" });',
        'defineRules("forbid-import", { bad: { message: "Missing target." } });',
        'defineRules("forbid-import", { bad: { kind: "forbid-global", target: "mod", message: "Wrong kind." } });',
        'defineRules("forbid-import", { bad: { target: "mod", member: ["run"], message: "Use a port." } });',
        'defineRules("require-registration", { bad: { target: "mod", message: "Missing registry." } });',
        'files({ role: "public" });',
        "imports({ to: imports({ builtin: true }) });",
        'imports({ anyOf: [{ phase: "runtime", owner: "unknown" }] });',
        'imports({ except: [{ members: ["load"] }] });',
        'imports({ resolution: "package" });',
        "imports({ anyOf: [async () => true] });",
        "imports({ targetPath: { unknown: true } });",
        "imports({ except: [anyFile] });",
        'declare const kind: "forbid-import" | "keep-private";',
        'defineRules(kind, { bad: { message: "Missing fields." } });',
        'defineRules(kind, { bad: { target: "mod", message: "Missing source." } });',
        'defineRules("forbid-global", { "cart/no-mail": { names: ["fetch"], message: (name) => name } });',
        'defineRules("keep-private", { "cart/hidden": { from: files({ under: "src" }), message: "Hide it." } });',
        'defineRules("require-registration", { "cart/run": { target: "mod", registry: "src/app.ts", message: "Load it." } });',
      ].join("\n"),
    );
    const errors = app.run({
      args: ["node_modules/typescript/bin/tsc", "-p", directory],
      exit: 2,
    }).stdout;
    const lines = [...errors.matchAll(/invalid\.test\.ts\((\d+),/g)].map((match) =>
      Number(match[1]),
    );

    assert.deepEqual(
      [...new Set(lines)],
      [7, 8, 9, 10, 11, 12, 13, 14, 15, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 34, 35],
      errors,
    );
  });

  await it("checks paths, conditions, message contexts and explicit execution at authoring time", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();

    app.write(
      `${directory}/rules/authoring.test.ts`,
      [
        'import { defineProject } from "../definitions/project.public.ts";',
        'import { defineRules, restrictImports } from "../definitions/rules.public.ts";',
        'import { definePaths } from "../definitions/selectors.public.ts";',
        'import { defineMessages } from "../definitions/messages.public.ts";',
        'import { definePortableModule } from "../definitions/portable.public.ts";',
        'import { testConsumer } from "../verification/consumer.public.ts";',
        'import { testDeclarations } from "../verification/declarations.public.ts";',
        'import { testLint } from "../verification/lint.public.ts";',
        'import { testAdoption, testLayout, testProject, testRule } from "../definitions/testing.public.ts";',
        'import type { RuleSet } from "../definitions/rules.public.ts";',
        "const group = defineRules({",
        '  disk: { kind:"forbid-import", from: source => !!source.owner, target: ({ dependency }) => dependency.specifier === "node:fs", message: ({ from }) => from.file },',
        '  logs: { kind:"forbid-global", names:["console"], message:"Use the logger." },',
        "});",
        'export const diskKind: "forbid-import" = group.disk.kind;',
        "group.disk.target;",
        "group.logs.names;",
        "// @ts-expect-error a neighboring rule cannot add fields to this one",
        "group.disk.names;",
        "// @ts-expect-error each group entry still rejects unknown fields",
        'defineRules({bad:{kind:"forbid-import", target:"node:fs", mesage:"Use storage.", message:"Use storage."}});',
        "const widened: RuleSet = group;",
        "defineRules(widened);",
        'defineRules<"disk">({ disk: group.disk });',
        "const project = defineProject({rules:[group]});",
        "const misspelled = { projet: project };",
        'const examples = {valid:[{}],invalid:[{files:{},at:[{file:"src/use.ts",line:1}]}]} as const;',
        "// @ts-expect-error a misspelled binding must never silently select isolated tests",
        'testRule(group, { ...misspelled, ...examples, id:"disk" });',
        "// @ts-expect-error the group only contains disk and logs",
        'testRule(group, {project,id:"other",...examples});',
        'export const layoutCase: Parameters<typeof testLayout>[1] = { name: "layout", expect: { "src/example.ts": { owner: "src" } } };',
        'export const ruleCase: Parameters<typeof testRule>[1] = { ...examples, project, id: "disk" };',
        'export const projectCase: Parameters<typeof testProject>[1] = { name: "boundaries", valid: [{}], invalid: [{files:{},at:[{file:"src/use.ts",line:1,code:"private_import"}]}] };',
        'const change = { file: "src/view.ts", append: "import \\"./load.js\\";" } as const;',
        'const allowed = { allow: { target: "src/load.ts", phase: "runtime" } } as const;',
        'export const adoption: Parameters<typeof testAdoption>[1] = { name: "imports", cases: [{ ...change, expect: allowed }] };',
        "testAdoption(project, adoption);",
        "// @ts-expect-error a named import rejection must identify the rule",
        'testAdoption(project, { name: "missing rule", cases: [{ ...change, expect: { reject: { code: "restricted_import", ...allowed.allow } } }] });',
        "// @ts-expect-error resolving an alias without an execution phase is ambiguous",
        'testAdoption(project, { name: "no phase", cases: [{ ...change, expect: { allow: { target: "src/load.ts" } } }] });',
        "// @ts-expect-error removing a cycle edge requires a known replacement",
        'testAdoption(project, { name: "no target", cases: [{ file: change.file, replace: ["a","b"], expect: { repair: { code: "file_cycle", ...allowed.allow } } }] });',
        "// @ts-expect-error adoption probes cannot be scoped even through a spread",
        'testAdoption(project, { ...adoption, scope: ["src"] });',
        "// @ts-expect-error a type extracted from the helper still rejects extra fields",
        "export const wrong: Parameters<typeof testLayout>[1] = { ...layoutCase, ipmorts: [] };",
        'const typo = { scpoe: ["src"] };',
        "// @ts-expect-error a spread cannot silently remove the scope",
        'testProject(project, {...typo, name:"scope", valid:[{}],invalid:[{files:{},at:[{file:"src/use.ts",line:1,code:"private_import"}]}]});',
        "// @ts-expect-error layout fields from spreads are checked too",
        'testLayout(project, { ...typo, name:"layout", expect:{"src/use.ts":{owner:null}} });',
        'const paths = definePaths("ui", { main: "main.ts" });',
        'const exact: "ui/main.ts" = paths.main;',
        "const module = definePortableModule({ files: [exact] });",
        'const ports = restrictImports({under:"ui", phase:"runtime"}, { "ui/mail": {target:"mail",message:({from})=>from.file}});',
        'defineProject({inventory:{source:"git"}, rules:({markedOwners})=>[ports, defineRules("forbid-import",{jobs:{from:markedOwners({under:"src",marker:"job.ts"}).marker, target:"sdk",message:"Use a port."}})]});',
        'defineMessages({owner_cycle:({issue})=>issue.route.join(" / "), private_import:({issue})=>issue.remedy});',
        "// @ts-expect-error a literal path is not widened to an open dictionary",
        "paths.typo;",
        "// @ts-expect-error caller must choose one inventory",
        'defineProject({inventory:{source:"git"},files:[]});',
        "// @ts-expect-error custom ownership belongs to the layout",
        'defineProject({ownership:[{under:"src",by:"folder"}]});',
        'const layout = {rootWorkspace:"package", production:"all", publicEntries:"public-only", ownership:[{under:"lib",by:"feature"}], composition:[]} as const;',
        'const config: import("../definitions/project.public.ts").ProjectDefinition = {layout};',
        "defineProject(config);",
        "defineProject(() => config);",
        'defineProject({layout,inventory:{source:"git"}, rules: ({inLayer})=>[defineRules("keep-private", {storage:{from:inLayer("storage"), message:"Use the port."}})]});',
        'defineProject({layout, rules: ({markedOwners}) => { markedOwners({under:"lib",marker:"job.ts"}); return []; }});',
        'defineProject({layout:{extend:{featuresIn:["shared"]}}});',
        'const grant = {entry: "src/ink.public.ts", from: "src/paint.ts", members: ["ink"]} as const;',
        'const review = {file: "src/load.ts",kind: "import", reason: "Verify the generated theme."} as const;',
        'defineProject({conventions:{allowReexports:[grant],reviewDynamicImports:[review],publicTypeAliases:"forbid"}});',
        'defineProject({conventions:{allowReexports:[{...grant,entry: source => source.role === "entry"}]}});',
        'defineProject({publicTypeAliases:"forbid"});',
        'declare const previous: { publicTypeAliases?: "forbid" | "allow" };',
        "defineProject(previous);",
        "declare const strict: boolean;",
        'defineProject({...(strict ? {publicTypeAliases:"forbid" as const} : {}), rules:[]});',
        'import type { Architecture } from "../engine/config/contract.ts";',
        "// @ts-expect-error native presets enforce the same exclusive choice",
        'const conflict: Architecture = {publicTypeAliases:"allow", conventions:{publicTypeAliases:"forbid"}};',
        "void conflict;",
        "// @ts-expect-error a single declaration controls the type alias convention",
        'defineProject({publicTypeAliases:"allow", conventions:{publicTypeAliases:"forbid"}});',
        "// @ts-expect-error the project cannot disable boundary checks",
        'defineProject({conventions:{private_import:"off"}});',
        "// @ts-expect-error the re-export must declare its members",
        "defineProject({conventions:{allowReexports:[{entry:grant.entry,from:grant.from}]}});",
        "// @ts-expect-error an asynchronous selector cannot grant a permission",
        "defineProject({conventions:{allowReexports:[{...grant,entry:async () => true}]}});",
        "// @ts-expect-error dynamic reviews require a reason",
        'defineProject({conventions:{reviewDynamicImports:[{file:review.file,kind:"require"}]}});',
        "// @ts-expect-error computed calls always require an exact file",
        "defineProject({conventions:{reviewDynamicImports:[{...review,file:() => true}]}});",
        "// @ts-expect-error arbitrary diagnostic codes cannot grant exceptions",
        'defineProject({conventions:{reviewDynamicImports:[{...review,kind:"private_import"}]}});',
        "// @ts-expect-error a custom layout requires an explicit public entry convention",
        'defineProject({layout:{rootWorkspace:"package",production:"all",ownership:layout.ownership,composition:[]}});',
        "// @ts-expect-error replacement cannot also extend the starter",
        'defineProject({layout:{...layout,extend:{featuresIn:["app"]}}});',
        "// @ts-expect-error old layout fields cannot override a new layout through a spread",
        'defineProject({...{layout, featuresIn:["app"]}});',
        "// @ts-expect-error a layered root needs its layer names",
        'defineProject({layout:{...layout,ownership:[{under:"api",by:"layer"}]}});',
        "// @ts-expect-error layer options do not belong on a feature root",
        'defineProject({layout:{...layout,ownership:[{under:"api",by:"feature",layers:["data"]}]}});',
        'const mixed = {under:"lib", by:"feature", groups:["nested"]} as const;',
        "// @ts-expect-error spread roots must use one ownership strategy",
        "defineProject({layout:{...layout,ownership:[mixed]}});",
        'const ambiguous = {...layout,featuresIn:["shared"]};',
        "// @ts-expect-error old options are invalid inside a reusable layout",
        "defineProject({layout:ambiguous});",
        "// @ts-expect-error an extension requires at least one choice",
        "defineProject({layout:{extend:{}}});",
        'import { inspectProject } from "../engine/inspect.public.ts";',
        "// @ts-expect-error the inventory cannot replace the workspace after discovery",
        'inspectProject({}, () => ({rules:{noLintDisable:true}, rootWorkspace:"container"}));',
        "// @ts-expect-error the layout cannot declare extra options",
        'defineProject({layout:{...layout,featuresIn:["shared"]}});',
        "// @ts-expect-error coding options must be spelled correctly",
        "defineProject({coding:{noLintDisable:true,maxParameter:4}});",
        "// @ts-expect-error public entries must be synchronous",
        "defineProject({layout:{...layout,publicEntries:async () => true}});",
        "// @ts-expect-error scopes are inherited",
        'restrictImports({under:"ui"},{one:{target:"mail",message:"Use a port.",phase:"type"}});',
        "// @ts-expect-error registry conditions are explicit",
        'defineRules("require-registration", {bad:{target:"jobs",message:"Register.",registry:"start.ts",when:true}});',
        "// @ts-expect-error private imports have no cycle path",
        'defineMessages({private_import:({issue})=>issue.route.join(" / ")});',
        "// @ts-expect-error callbacks must be synchronous",
        'defineMessages({owner_cycle:async ()=>"wait"});',
        "// @ts-expect-error invalid package key",
        'definePortableModule({files:["src/run.ts"],deps:[]});',
        "// @ts-expect-error only built-in execution modes are supported",
        'testConsumer(module,{entry:"run.ts",runtime:"shell"});',
        "// @ts-expect-error explicit consumer entry required",
        "testConsumer(module,{});",
        "// @ts-expect-error declarations require an entry",
        'testDeclarations({allowPackages:["driver"]});',
        "// @ts-expect-error lint expectations need a code",
        'testLint({files:{"src/start.ts":""}, errors:[{file:"src/start.ts"}]});',
      ].join("\n"),
    );

    app.run({ args: ["node_modules/typescript/bin/tsc", "-p", directory] });
  });

  await it("runs the module conventions from the guide in a new project with the published examples", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();

    const readme = app.read(`${directory}/README.md`);
    const definition = readme.match(
      /## Conventions and invariants[\s\S]*?```ts\n([\s\S]*?)```/,
    )?.[1];
    assert.ok(definition);
    assert.equal(
      definition,
      app
        .read(`${directory}/examples/conventions.ts`)
        .replaceAll('"../definitions/', '"./definitions/'),
    );
    app.configure(definition);
    const test = app
      .read(`${directory}/examples/conventions.test.ts`)
      .replace('"./conventions.ts"', '"./project.ts"')
      .replace('"../definitions/', '"./definitions/');
    app.write(`${directory}/project.test.ts`, test);
    app.run({ args: ["node_modules/typescript/bin/tsc", "-p", directory] });
    app.run({ args: ["--test", `${directory}/project.test.ts`] });

    app.write("src/paint/brush.public.ts", 'export { mix } from "./palette.js";');
    app.write("src/paint/palette.ts", "export function mix() {}");
    app.write("src/paint/preview.ts", "import(theme);");
    const result = JSON.parse(app.check(["--json", "--explain"]).stdout);
    assert.deepEqual(result.issues, []);
    assert.equal(result.imports, 1);
    assert.equal(result.reviews.length, 1);
    assert.equal(result.reviews[0].code, "dynamic_import");
    assert.equal(result.sources[0].role, "entry");
    assert.equal(result.sources[1].role, "internal");
  });

  await it("runs the first boundary test before an application or Git repo exists", () => {
    using app = makeConsumer();
    const copy = app.copy();
    assert.match(copy.stdout, /DECISIONS\.md/);
    const guide = app.read(`${directory}/DECISIONS.md`);
    assert.match(guide, /README\.md#try-a-decision-before-writing-app-code/);
    const readme = app.read(`${directory}/README.md`);
    const snippet = readme.match(
      /## Try a decision before writing app code[\s\S]*?```ts\n([\s\S]*?)```/,
    )?.[1];
    assert.ok(snippet);
    app.linkDependencies();

    const test = `${directory}/project.test.ts`;
    app.write(test, snippet);
    app.run({ args: ["--test", test] });
    app.run({ args: ["node_modules/typescript/bin/tsc", "-p", directory] });

    assert.match(app.check(["--discover"], 2).stderr, /No implementation files/);
    app.write(test, snippet.replace("../catalog/db.js", "../catalog/contract.js"));
    const failed = app.run({ args: ["--test", test], exit: 1 });
    assert.match(failed.stdout + failed.stderr, /private_import/);
  });

  await it("catches an unregistered runtime group and a broken alias even when the real app stays clean", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();
    app.write("src/shop/entry.client.tsx", "export {};");
    app.write("src/shop/load.server.ts", "export {};");
    const before = app.check(["--json"]).stdout;
    const discovery = app.check(["--discover"]).stdout;
    assert.match(discovery, /entry\.client\.tsx.*load\.server\.ts/);
    assert.match(discovery, /No baseline needed/);
    assert.doesNotMatch(discovery, /Where to start|--baseline init/);

    const starter = app.read(policy);
    const test = `${directory}/rules/runtime.test.ts`;
    const snippet = app
      .read(`${directory}/examples/runtime.test.ts`)
      .replace(
        'import { defineProject } from "../definitions/project.public.ts";',
        'import project from "../project.ts";',
      )
      .replace("const project = defineProject({ rules: [runtime] });", "");
    app.write(`${directory}/rules/runtime.ts`, app.read(`${directory}/examples/runtime.ts`));
    app.write(test, snippet);
    const missing = app.run({ args: ["--test", test], exit: 1 });
    assert.match(missing.stdout + missing.stderr, /not registered/);

    app.configure(
      `import { runtime } from "./rules/runtime.ts";\n${starter.replace("rules: []", "rules: [runtime]")}`,
    );
    assert.equal(app.check(["--json"]).stdout, before);
    app.run({ args: ["node_modules/typescript/bin/tsc", "-p", directory] });
    app.run({ args: ["--test", test] });

    // The test fixture and the application each own their mappings.
    const trace = ["--trace-imports", "src/shop/entry.client.tsx"];
    app.write("src/shop/entry.client.tsx", 'import "shop/load.server";');
    app.write(
      "tsconfig.json",
      JSON.stringify({ compilerOptions: { paths: { "shop/*": ["./src/shop/*"] } } }),
    );
    assert.match(app.check(trace, 1).stdout, /browser\/no-server/);
    app.write("tsconfig.json", "{}");
    assert.match(app.check(trace).stdout, /runtime\/external/);
    app.run({ args: ["--test", test] });

    app.write(test, snippet.replace('"shop/*"', '"unrelated/*"'));
    const broken = app.run({ args: ["--test", test], exit: 1 });
    assert.match(broken.stdout + broken.stderr, /Unexpected import/);
  });

  await it("proves a repair and a missing protection before recording debt, then tests the return", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();

    const guide = app.read(`${directory}/ADOPTION.md`);
    const [snippet, extraCases, reversal] = [...guide.matchAll(/```ts\n([\s\S]*?)```/g)].map(
      (hit) => hit[1],
    );
    assert.ok(snippet && extraCases && reversal);
    const test = `${directory}/adoption.test.ts`;
    app.write(test, snippet);
    const file = "src/catalog/view.ts";
    const original = 'import { format } from "./index.js";\nconsole.log(format());';
    app.write(file, original);
    app.write("src/catalog/index.ts", 'import "./view.js"; export { format } from "./format.js";');
    app.write("src/catalog/format.ts", 'export function format() { return ""; }');
    app.write("src/other/format.ts", 'export function format() { return ""; }');

    const run = (exit = 0) =>
      app.run({ args: ["--test", "--test-reporter=tap", test], exit }).stdout;
    const registered = app.read(policy);
    const disabled = registered.replace("noLintDisable: true", "noLintDisable: false");
    const before = app.check(["--json"], 1).stdout;
    assert.match(run(), /# pass 2\b/);
    app.configure(disabled);
    const missing = run(1);
    assert.match(
      missing,
      /Expected a new \[lint_disable\] in src\/catalog\/format\.ts\. Added none/,
    );
    assert.match(missing, /# fail 1\b/);
    app.configure(registered);
    assert.match(run(), /# pass 2\b/);
    assert.equal(app.read(file), original);
    assert.equal(app.check(["--json"], 1).stdout, before);

    // Breaking the same cycle by reaching into a different owner must fail.
    const wrongOwner = snippet
      .replace("./format.js", "../other/format.js")
      .replace("src/catalog/format.ts", "src/other/format.ts");
    app.write(test, wrongOwner);
    assert.match(run(1), /repair introduced \[private_import\].*src\/other\/format\.ts/);

    // A project with existing suppressions can also try a duplicate and a substitution.
    const suppressed = original.replace(
      "console.log",
      "// eslint-disable-next-line no-console\nconsole.log",
    );
    app.write(file, suppressed);
    const expanded = snippet.replace("\n  ],", `\n${extraCases}  ],`);
    app.write(test, expanded);
    assert.match(run(), /# pass 4\b/);
    app.configure(disabled);
    assert.match(run(1), /# fail 3\b/);
    app.configure(registered);
    assert.match(run(), /# pass 4\b/);
    app.run({ args: ["node_modules/typescript/bin/tsc", "-p", directory] });
    app.check(["--baseline", "init"]);
    const baseline = app.read("architecture.baseline.json");
    run();
    assert.equal(app.read("architecture.baseline.json"), baseline);
    app.check(["--ratchet"]);

    app.write(file, suppressed.replace("./index.js", "./format.js"));
    assert.match(run(1), /unique replacement/);
    assert.equal(app.read("architecture.baseline.json"), baseline);
    app.write(test, expanded.replace(/cases: \[[\s\S]*?\n    \},\n/, `cases: [\n${reversal}`));
    assert.match(run(), /# pass 4\b/);
    app.run({ args: ["node_modules/typescript/bin/tsc", "-p", directory] });
    app.check(["--baseline", "prune"]);
    app.check(["--ratchet"]);
    app.write(file, suppressed);
    assert.match(app.check(["--ratchet"], 1).stdout, /file_cycle/);
  });

  await it("tests every real app in the guide, including a new deployment or a lost mapping", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();

    const guide = app.read(`${directory}/DECISIONS.md`);
    const snippet = guide.match(/```ts\n([\s\S]*?)```/)?.[1];
    assert.ok(snippet);
    const test = `${directory}/browser.test.ts`;
    app.write(test, snippet);
    const rule = `${directory}/rules/runtime.ts`;
    const runtime = app.read(`${directory}/examples/runtime.ts`);
    app.write(rule, runtime);
    app.configure(
      `import { runtime } from "./rules/runtime.ts";\n${app
        .read(policy)
        .replace("rules: []", "rules: [runtime]")}`,
    );
    const alias = JSON.stringify({ compilerOptions: { paths: { "~/*": ["./src/*"] } } });
    const run = (exit = 0) =>
      app.run({ args: ["--test", "--test-reporter=tap", test], exit }).stdout;

    mkdirSync(join(app.root, "apps"));
    assert.match(run(1), /at least one adoption case/);
    for (const name of ["admin", "store"]) {
      app.write(`apps/${name}/package.json`, JSON.stringify({ name }));
      app.write(`apps/${name}/tsconfig.json`, alias);
      app.write(`apps/${name}/src/entry.client.tsx`, "export {};");
      app.write(`apps/${name}/src/load.server.ts`, "export type Order = string;");
      app.write(`apps/${name}/src/shared.ts`, "export {};");
    }
    app.write("package.json", JSON.stringify({ workspaces: ["apps/*"], type: "module" }));
    const before = app.check(["--json"]).stdout;
    const discovery = JSON.parse(app.check(["--discover", "--json"]).stdout);
    const runtimeGroups = discovery.adoption.decisions.find(
      (d: { topic: string }) => d.topic === "runtime",
    ).groups;
    assert.deepEqual(
      runtimeGroups.map((g: { workspace: string }) => g.workspace),
      ["apps/admin", "apps/store"],
    );
    assert.match(run(), /# pass 8\b/);
    app.run({ args: ["node_modules/typescript/bin/tsc", "-p", directory] });
    assert.equal(app.check(["--json"]).stdout, before);

    app.write(
      rule,
      runtime.replace("browserFiles = files({", 'browserFiles = files({ under: "apps/admin",'),
    );
    const partial = run(1);
    assert.match(partial, /# fail 2\b/);
    assert.match(partial, /browser\/no-server.*apps\/store\/src\/entry.client/);
    assert.equal(app.check(["--json"]).stdout, before);

    app.write(rule, runtime);
    app.write("apps/store/tsconfig.json", "{}");
    const broken = run(1);
    assert.match(broken, /runtime\/external/);
    assert.match(broken, /type\/external/);
    app.write("apps/store/tsconfig.json", alias);
    app.write("apps/kiosk/package.json", JSON.stringify({ name: "kiosk" }));
    assert.match(run(1), /Cannot edit apps\/kiosk\/src\/entry.client.tsx/);
  });

  await it("runs the layout and test guides against a copy without Git", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();

    const guide = app.read(`${directory}/AUTHORING.md`);
    const test = guide.match(/```ts\n([\s\S]*?)```/)?.[1];
    assert.ok(test);
    app.write(`${directory}/project.test.ts`, test);
    app.run({ args: ["--test", `${directory}/project.test.ts`] });

    const readme = app.read(`${directory}/README.md`);
    const layout = readme.match(/## Choose a layout[\s\S]*?```ts\n([\s\S]*?)```/)?.[1];
    assert.ok(layout);
    app.configure(layout);
    app.write("app/areas/cart/read.ts", 'import "../catalog/api.public.js";');
    app.write("app/areas/catalog/api.public.ts", "export const list = 1;");
    app.write("app/areas/catalog/service.ts", "export const open = 1;");
    app.write("app/start/main.ts", 'import "../areas/catalog/service.js";');
    app.write("src/shared/clock.ts", "export const clock = 1;");
    app.run({ args: ["node_modules/typescript/bin/tsc", "-p", directory] });
    const report = JSON.parse(app.check(["--json", "--explain"]).stdout);
    assert.deepEqual(report.issues, []);
    assert.deepEqual(
      report.sources.map((file: { owner: string | null }) => file.owner),
      ["app/areas/cart", "app/areas/catalog", "app/areas/catalog", null, null],
    );

    // The test from the starter must notice that the layout has changed.
    const stale = app.run({ args: ["--test", `${directory}/project.test.ts`], exit: 1 });
    assert.match(stale.stdout + stale.stderr, /Unexpected owner/);
  });

  await it("runs the first local rule from the authoring guide and catches a missing registration", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();

    const guide = app
      .read(`${directory}/AUTHORING.md`)
      .split("## Add a rule")[1]
      ?.split("## Choose")[0];
    assert.ok(guide);
    const snippets = [...guide.matchAll(/```ts\n([\s\S]*?)```/g)].map((hit) => hit[1]);
    const [project, test] = snippets;
    assert.ok(project && test);
    app.write(`${directory}/rules/orders.ts`, app.read(`${directory}/examples/orders.ts`));
    const path = `${directory}/rules/orders.test.ts`;
    app.write(path, test);
    app.configure(project);
    app.run({ args: ["node_modules/typescript/bin/tsc", "-p", directory] });
    app.run({ args: ["--test", path] });
    app.configure(project.replace("rules: [orders]", "rules: []"));
    const failed = app.run({ args: ["--test", path], exit: 1 });
    assert.match(failed.stdout + failed.stderr, /not registered/);
  });

  await it("runs both selector guide snippets with the published layout and a fresh Git inventory", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();

    const guide = app.read(`${directory}/SELECTORS.md`);
    const [group, entry] = [...guide.matchAll(/```ts\n([\s\S]*?)```/g)].map((hit) => hit[1]);
    assert.ok(group && entry);
    app.configure(entry);
    app.write(`${directory}/rules/orders.ts`, group);
    app.write(
      `${directory}/rules/example.test.ts`,
      [
        'import { testProject, testRule } from "../definitions/testing.public.ts";',
        'import project from "../project.ts";',
        'import { orders } from "./orders.ts";',
        'const marker = { "api/mail/job.public.ts": "" };',
        'const timers = { "api/mail/run.ts": \'import "node:timers";\' };',
        "testProject(project, {",
        '  name: "an owner marker outside the scope still matters", inventory: "git", scope: ["api/mail/run.ts"],',
        "  valid: [timers],",
        "  invalid: [{ files: { ...timers, ...marker }, at: [",
        '    { file: "api/mail/run.ts", line: 1, code: "restricted_import", ruleId: "jobs/no-clock" },',
        "  ] }],",
        "});",
        "testProject(project, {",
        '  name: "only storage code loads the driver", inventory: "git",',
        '  valid: [{ "api/cart/store/read.ts": \'import "driver";\' }],',
        '  invalid: [{ files: { "api/cart/domain/read.ts": \'import "driver";\' }, at: [',
        '    { file: "api/cart/domain/read.ts", line: 1, code: "restricted_import", ruleId: "domain/no-storage" },',
        "  ] }],",
        "});",
        'const api = { "src/catalog/storage/read.public.ts": "export type Product = string;" };',
        "testRule(orders, {",
        '  id: "orders/no-other-storage",',
        '  valid: [{ ...api, "src/orders/use.ts": \'import type { Product } from "../catalog/storage/read.public.js";\' }],',
        '  invalid: [{ files: { ...api, "src/orders/use.ts": \'import "../catalog/storage/read.public.js";\' },',
        '    at: [{ file: "src/orders/use.ts", line: 1 }],',
        "  }],",
        "});",
      ].join("\n"),
    );

    app.run({ args: ["node_modules/typescript/bin/tsc", "-p", directory] });
    app.run({ args: ["--test", `${directory}/rules/example.test.ts`] });

    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
    );
    execFileSync("git", ["init", "--quiet"], { cwd: app.root, env });
    app.write("api/cart/store/read.ts", 'import "driver";');
    app.write("tools/other.ts", "export const name = 'tool';");
    const local = JSON.parse(app.check(["--json", "--explain"]).stdout);
    assert.deepEqual(
      local.sources.map((item: { file: string }) => item.file),
      ["api/cart/store/read.ts", "tools/other.ts"],
    );

    using other = makeConsumer();
    execFileSync("git", ["init", "--quiet"], { cwd: other.root, env });
    other.write(`${directory}/other.ts`, "export const name = 'external';");
    const external = JSON.parse(app.check(["--root", other.root, "--json", "--explain"]).stdout);
    assert.equal(external.files, 1);
    assert.equal(external.sources[0].file, `${directory}/other.ts`);
  });

  await it("runs the portable module, consumer, declaration and CLI examples in a new ESM project", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();
    const guide = app.read(`${directory}/VERIFICATION.md`);
    const snippets = [...guide.matchAll(/```ts\n([\s\S]*?)```/g)].map((hit) => hit[1]);
    const [paint, consumer, portableTest, typeTest, lintTest, inspect] = snippets;
    assert.equal(snippets.length, 6);
    assert.ok(paint && consumer && portableTest && typeTest && lintTest && inspect);
    app.write("src/paint/brush.ts", 'export const color = () => "green";');
    app.write("fixtures/consumer.ts", consumer);
    app.write(`${directory}/rules/paint.ts`, paint);
    app.write(`${directory}/rules/paint.test.ts`, portableTest);
    app.write(`${directory}/rules/types.test.ts`, typeTest);
    // The optional lint example typechecks without a linter in the starter.
    app.write(`${directory}/rules/lint.test.ts`, lintTest);
    const command = `${directory}/inspect.ts`;
    app.write(command, inspect);
    app.configure(
      [
        'import { defineProject } from "./definitions/project.public.ts";',
        'import { paintRules } from "./rules/paint.ts";',
        "export default defineProject({ rules: [paintRules] });",
      ].join("\n"),
    );

    app.run({ args: ["node_modules/typescript/bin/tsc", "-p", directory] });
    app.run({
      args: ["--test", `${directory}/rules/paint.test.ts`, `${directory}/rules/types.test.ts`],
    });
    app.check();
    app.write("src/editor/tool.ts", 'import "../paint/brush.js";');
    const { stdout } = app.run({ args: [command, "--json"], exit: 1 });
    const result = JSON.parse(stdout);
    const standard = JSON.parse(app.check(["--json"], 1).stdout);
    assert.equal(result.issues.length, 1);
    const { displayMessage, ...issue } = result.issues[0];
    assert.deepEqual(issue, standard.issues[0]);
    assert.equal(issue.code, "private_import");
    assert.equal(displayMessage, "Use the public API of src/paint for ../paint/brush.js.");
    assert.ok(app.run({ args: [command], exit: 1 }).stdout.includes(displayMessage));
    app.write("src/paint/brush.ts", 'import "other";');
    const broken = JSON.parse(app.check(["--json", "src/paint"], 1).stdout);
    // The report also includes the incoming import of this private file.
    assert.deepEqual(broken.issues, [
      issue,
      {
        file: "src/paint/brush.ts",
        line: 1,
        column: 1,
        code: "restricted_import",
        ruleId: "paint/portable",
        message: "Keep paint usable outside the editor. Found other",
      },
    ]);

    for (const [option, invalid, error] of [
      ["format", "silent", /standard or compact/],
      ["messageKey", "code", /displayMessage or originalMessage/],
    ] as const) {
      app.write(command, inspect.replace('format: "compact"', `${option}: "${invalid}"`));
      assert.match(app.run({ args: [command, "--json"], exit: 2 }).stderr, error);
    }
  });

  await it("should preserve workspace and registry checks when the report is scoped", () => {
    using app = makeConsumer();
    app.copy();
    app.linkDependencies();

    for (const [file, contents] of Object.entries(makeWorkspace())) {
      app.write(file, contents);
    }

    app.write(
      "apps/editor/src/font/use.ts",
      [
        'import "@studio/labels";',
        'import "../../../../packages/labels/src/labels/keys.js";',
        'import { define } from "extensions";',
      ].join("\n"),
    );
    app.write("apps/editor/src/composition/register.ts", "");
    app.configure(
      [
        "export default { rules: { registries: [",
        '  { target: "extensions", members: ["define"], registry: "apps/editor/src/composition/register.ts" },',
        "] } };",
      ].join("\n"),
    );

    const report = JSON.parse(app.check(["--json", "apps/editor/src/font"], 1).stdout);

    assert.deepEqual(report.issues.map((issue: { code: string }) => issue.code).toSorted(), [
      "missing_registration",
      "package_boundary",
    ]);
  });
});
