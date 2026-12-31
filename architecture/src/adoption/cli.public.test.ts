import assert from "node:assert/strict";
import { existsSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  appFile,
  file,
  makeCart,
  privateImport,
  protectedCommit,
} from "../../test/adoption/fixture.ts";
import { parseBaseline } from "./compare.public.ts";

const publicImport = 'import "../catalog/contract.js";';

await describe("adopting a copied checker", async () => {
  await it("should start strict, discover without writing and retire only reviewed fixes", () => {
    using app = makeCart();
    const before = app.check(["--json", "--explain"], 1).stdout;
    const discovery = JSON.parse(app.check(["--discover", "--explain", "--json"]).stdout);
    const { adoption, ...strict } = discovery;

    assert.deepEqual(strict, JSON.parse(before));
    assert.equal(adoption.counts.diagnostics, 1);
    assert.deepEqual(adoption.coding, {
      noLintDisable: strict.files,
      maxParameters: strict.files,
      kebabCasePaths: 0,
      explicitMembers: 0,
    });
    assert.equal(adoption.priorities[0].subject, "src/catalog/query.ts");
    assert.equal(adoption.decisions[0].topic, "ownership");
    assert.equal(adoption.decisions[0].source.file, "src/catalog/query.ts");
    assert.equal(adoption.decisions[0].consumer, appFile);
    assert.ok(!existsSync(join(app.root, file)));
    const summary = app.check(["--discover"]).stdout;
    assert.match(summary, /1 strict finding, 0 reviews/);
    assert.ok(summary.includes(adoption.decisions[0].question));
    assert.ok(summary.includes(adoption.decisions[0].check));
    assert.match(summary, /DECISIONS\.md[\s\S]+Where to start/);
    assert.match(summary, /Coding checks by file: noLintDisable \d+\/\d+.*kebabCasePaths 0\//);
    assert.match(summary, /1 × .*private_import.* in 1 file\n/);
    assert.doesNotMatch(summary, /Keep package\.json unchanged/);
    assert.match(summary, /src\/catalog\/contract.ts/);
    assert.match(app.check(["--ratchet"], 2).stderr, /Missing architecture.baseline.json/);

    assert.match(app.check(["--baseline", "init"]).stdout, /Created .* with 1 occurrence\./);
    const reviewed = app.read(file);
    assert.match(app.check(["--baseline", "init"], 2).stderr, /Cannot create/);
    assert.equal(app.read(file), reviewed);
    assert.equal(app.check(["--json", "--explain"], 1).stdout, before);
    assert.doesNotMatch(reviewed, /decisions|question|coding/);
    assert.doesNotMatch(app.check(["--ratchet", "--json"]).stdout, /"decisions"/);
    assert.match(app.check(["--ratchet"]).stdout, /1 known, 0 new, 0 resolved/);
    assert.doesNotMatch(app.check(["--ratchet"]).stdout, /private_import/);
    assert.match(app.check(["--ratchet", "--details"]).stdout, /private_import/);

    app.write(appFile, `${privateImport}\n${privateImport}`);
    assert.match(
      app.check(["--ratchet"], 1).stdout,
      /src\/cart\/item.ts:2:\d+ \[new private_import\]/,
    );
    assert.match(app.check(["--baseline", "prune"], 1).stdout, /1 new/);
    assert.equal(app.read(file), reviewed);

    app.write(appFile, publicImport);
    assert.match(app.check(["--ratchet"], 1).stdout, /--baseline prune/);
    assert.equal(app.read(file), reviewed);
    const pruned = JSON.parse(app.check(["--baseline", "prune", "--json"]).stdout);
    assert.equal(pruned.adoption.status, "clean");
    assert.equal(pruned.adoption.written, true);
    assert.deepEqual(parseBaseline(app.read(file)).entries, []);
    assert.equal(
      JSON.parse(app.check(["--baseline", "prune", "--json"]).stdout).adoption.written,
      false,
    );
    assert.equal(JSON.parse(app.check(["--json"]).stdout).issues.length, 0);
    app.write(appFile, privateImport);
    assert.match(app.check(["--ratchet"], 1).stdout, /0 known, 1 new/);
    assert.ok(!readdirSync(app.root).some((name) => name.startsWith(".architecture-")));
  });

  await it("keeps the existing package API while explaining the same debt in strict and adoption modes", () => {
    using app = makeCart();
    const manifest = "packages/labels/package.json";
    const main = JSON.stringify({ name: "@studio/labels", main: "./index.ts" });
    const use = 'import "@studio/labels";';
    app.write("package.json", JSON.stringify({ type: "module", workspaces: ["packages/*"] }));
    app.write(manifest, main);
    app.write("packages/labels/index.ts", "export const title = 'blue';");
    app.write(appFile, use);

    const strict = JSON.parse(app.check(["--json"], 1).stdout);
    assert.equal(strict.issues[0].code, "package_boundary");
    assert.equal(strict.issues[0].message, "Declare a package export for @studio/labels.");
    assert.deepEqual(JSON.parse(app.check(["--discover", "--json"]).stdout).issues, strict.issues);
    const summary = app.check(["--discover", "--details"]).stdout;
    assert.match(summary, /Keep package\.json unchanged/);
    assert.match(summary, /baseline/);
    assert.equal(existsSync(join(app.root, file)), false);

    app.check(["--baseline", "init"]);
    const baseline = app.read(file);
    app.check(["--ratchet"]);
    app.write(appFile, [use, use].join("\n"));
    const regression = app.check(["--ratchet"], 1).stdout;
    assert.match(regression, /1 known, 1 new/);
    for (const text of [summary, app.check([], 1).stdout, regression]) {
      assert.match(text, /@studio\/labels.*--trace-imports/);
      assert.doesNotMatch(text, /Declare a package export/);
    }

    const custom = "tools/architecture/custom.ts";
    app.write(
      custom,
      [
        'import { runChecker } from "./definitions/cli.public.ts";',
        'process.exitCode = await runChecker({ project: () => import("./project.ts"),',
        '  messages: { package_boundary: "Use the catalog entry." } });',
      ].join("\n"),
    );
    assert.match(
      app.run({ args: [custom, "--ratchet"], exit: 1 }).stdout,
      /Use the catalog entry\./,
    );
    assert.equal(app.read(manifest), main);
    assert.equal(app.read(file), baseline);
  });

  await it("should verify a protected commit and refuse an inflated local allowance even if it matches the code", () => {
    using app = makeCart();
    app.check(["--baseline", "init"]);
    const original = app.read(file);
    const base = protectedCommit(app.root, original);

    app.write(appFile, publicImport);
    app.check(["--baseline", "prune", "--base", base]);
    app.check(["--ratchet", "--base", base]);
    const fixed = protectedCommit(app.root, app.read(file));
    app.write(file, original);
    app.write(appFile, privateImport);
    app.check(["--ratchet"]);
    const blocked = JSON.parse(app.check(["--ratchet", "--base", fixed, "--json"], 1).stdout);
    assert.equal(blocked.adoption.comparison.added.length, 0);
    assert.equal(blocked.adoption.comparison.unapproved.length, 1);
    assert.match(
      app.check(["--baseline", "prune", "--base", fixed], 1).stdout,
      /Unapproved baseline entry/,
    );
    assert.match(app.check(["--ratchet", "--base", "HEAD"], 2).stderr, /full protected commit/);
    assert.match(app.check(["--ratchet", "--base", "a".repeat(40)], 2).stderr, /Cannot read/);
    assert.equal(app.read(file), original);
  });

  await it("should use the selected root for both the working file and protected Git path", () => {
    using app = makeCart();
    const directory = "client app";
    const nested = join(directory, file);
    app.write(join(directory, "src/app.ts"), "export {};");
    const root = ["--root", directory];

    app.check([...root, "--baseline", "init"]);
    assert.equal(existsSync(join(app.root, file)), false);
    const commit = protectedCommit(app.root, { directory, text: app.read(nested) });
    app.check([...root, "--ratchet", "--base", commit]);
    assert.match(app.check(["--ratchet"], 2).stderr, /Missing/);
  });

  await it("should preserve a concurrent baseline edit during a repair", () => {
    using app = makeCart();
    app.check(["--baseline", "init"]);
    app.write(appFile, publicImport);
    const concurrent = '{"version":1,"entries":[]}';
    app.configure(
      [
        'import { writeFileSync } from "node:fs";',
        'import { defineProject } from "./definitions/project.public.ts";',
        "export default defineProject(() => {",
        `  writeFileSync("${file}", '${concurrent}');`,
        "  return {};",
        "});",
      ].join("\n"),
    );
    assert.match(app.check(["--baseline", "prune"], 2).stderr, /changed during the scan/);
    assert.equal(app.read(file), concurrent);
  });

  await it("should keep project advice and identify a newly forbidden member in the compact output", () => {
    using app = makeCart();
    const command = "tools/architecture/custom.ts";
    app.write(
      command,
      [
        'import { runChecker } from "./definitions/cli.public.ts";',
        'process.exitCode = await runChecker({ project: () => import("./project.ts"),',
        '  messages: { restricted_import: "Keep storage behind the adapter." } });',
      ].join("\n"),
    );
    app.configure(
      [
        'import { defineProject } from "./definitions/project.public.ts";',
        'import { defineRules } from "./definitions/rules.public.ts";',
        'export default defineProject({ rules: [defineRules("forbid-import", {',
        '  "cart/no-fs": { target: "node:fs", members: ["readFile", "writeFile"], message: "Use storage." },',
        "})] });",
      ].join("\n"),
    );
    app.write(appFile, 'import { readFile } from "node:fs";');
    app.check(["--baseline", "init"]);
    app.write(appFile, 'import { readFile, writeFile } from "node:fs";');
    const changed = app.run({ args: [command, "--ratchet"], exit: 1 });
    assert.match(changed.stdout, /writeFile .*node:fs.*Keep storage behind the adapter/);
    assert.doesNotMatch(changed.stdout, /readFile/);
  });

  await it("should name each new local export alongside a known forward", () => {
    using app = makeCart();
    app.write(appFile, "export const value = 1;");
    const prefix = 'import {value} from "./item.js"; const local = 1; type Size = number;';
    app.write("src/cart/contract.ts", `${prefix} export {value};`);
    app.check(["--baseline", "init"]);
    app.write("src/cart/contract.ts", `${prefix} export {value, local, type Size};`);
    const changed = app.check(["--ratchet"], 1);
    assert.match(changed.stdout, /\[new public_list\] local /);
    assert.match(changed.stdout, /\[new public_list\] Size /);
    assert.doesNotMatch(changed.stdout, /new public_forward/);
  });

  await it("should format secondary member rules before writing or reporting the baseline", () => {
    using app = makeCart();
    const command = "tools/architecture/custom.ts";
    app.write(
      command,
      [
        'import { runChecker } from "./definitions/cli.public.ts";',
        'process.exitCode = await runChecker({ project: () => import("./project.ts"),',
        '  messages: { restricted_import: ({issue}) => "Advice for " + issue.ruleId } });',
      ].join("\n"),
    );
    app.configure(
      [
        'import { defineProject } from "./definitions/project.public.ts";',
        'import { defineRules } from "./definitions/rules.public.ts";',
        'export default defineProject({ rules: [defineRules("forbid-import", {',
        '  "cart/read": { target: "node:fs", members: ["readFile"], message: "Read." },',
        '  "cart/write": { target: "node:fs", members: ["writeFile"], message: "Write." },',
        "})] });",
      ].join("\n"),
    );
    app.write(appFile, 'import { readFile, writeFile } from "node:fs";');
    const invalid = "tools/architecture/invalid.ts";
    app.write(
      invalid,
      app
        .read(command)
        .replace('"Advice for " + issue.ruleId', 'issue.ruleId === "cart/write" ? "" : undefined'),
    );
    assert.match(app.run({ args: [invalid, "--baseline", "init"], exit: 2 }).stderr, /nonempty/);
    assert.ok(!existsSync(join(app.root, file)));
    app.write(appFile, 'import { readFile } from "node:fs";');
    app.check(["--baseline", "init"]);
    app.write(appFile, 'import { readFile, writeFile } from "node:fs";');
    const changed = app.run({ args: [command, "--ratchet"], exit: 1 });
    assert.match(changed.stdout, /writeFile .*node:fs.*Advice for cart\/write/);
    assert.doesNotMatch(changed.stdout, /Advice for cart\/read/);
    const details = app.run({ args: [command, "--ratchet", "--details"], exit: 1 });
    assert.deepEqual(details.stdout.match(/Advice for cart\/\w+/g), [
      "Advice for cart/write",
      "Advice for cart/read",
    ]);
    const json = JSON.parse(app.run({ args: [command, "--ratchet", "--json"], exit: 1 }).stdout);
    assert.equal(json.issues.length, 1);
    assert.equal(json.issues[0].displayMessage, "Advice for cart/read");
    const added = json.adoption.comparison.added[0].issue;
    assert.equal(added.displayMessage, "Advice for cart/write");
    assert.match(added.message, /^Write\./);
  });

  await it("should reject incompatible modes, scoped writes, invalid inputs and incomplete checks", () => {
    using app = makeCart();
    for (const args of [
      ["--discover", "src/cart"],
      ["--discover", "--ratchet"],
      ["--ratchet", "--baseline", "prune"],
      ["--baseline", "init", "src"],
      ["--baseline", "init", "--baseline", "init"],
      ["--baseline", "update"],
      ["--base", "a".repeat(40)],
      ["--baseline", "init", "--base", "a".repeat(40)],
    ]) {
      assert.equal(app.check(args, 2).stdout, "");
    }

    assert.equal(existsSync(join(app.root, file)), false);
    app.write("tsconfig.json", '{"extends":"./missing.json"}');
    assert.match(app.check(["--baseline", "init"], 2).stderr, /missing\.json/);
    assert.equal(existsSync(join(app.root, file)), false);
    app.write("tsconfig.json", "{}");
    app.write(file, '{"version":99,"entries":[]}');
    assert.match(app.check(["--baseline", "prune"], 2).stderr, /Invalid architecture baseline/);
    assert.equal(app.read(file), '{"version":99,"entries":[]}');
    assert.match(app.check(["--ratchet"], 2).stderr, /Invalid architecture baseline/);
    assert.equal(JSON.parse(app.check(["--json"], 1).stdout).adoption, undefined);
  });

  await it("should finish validating custom output before publishing any file", () => {
    using app = makeCart();
    const command = "tools/architecture/custom.ts";
    app.write(
      command,
      [
        'import { runChecker } from "./definitions/cli.public.ts";',
        'process.exitCode = await runChecker({ project: () => import("./project.ts"),',
        '  messages: { private_import: () => "" } });',
      ].join("\n"),
    );

    assert.match(app.run({ args: [command, "--baseline", "init"], exit: 2 }).stderr, /nonempty/);
    assert.equal(existsSync(join(app.root, file)), false);
  });

  await it("should refuse to initialize, inspect or replace a linked reference", () => {
    using app = makeCart();
    const other = "reviewed.json";
    const text = '{"version":1,"entries":[]}';
    app.write(other, text);
    symlinkSync(join(app.root, other), join(app.root, file), "file");
    assert.match(app.check(["--baseline", "init"], 2).stderr, /Cannot create/);
    assert.match(app.check(["--baseline", "prune"], 2).stderr, /regular file/);
    assert.match(app.check(["--ratchet"], 2).stderr, /regular file/);
    assert.equal(app.read(other), text);
  });
});
