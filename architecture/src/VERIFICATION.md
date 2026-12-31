# Verify a public module

A source rule can prevent an import. Two more questions matter when other applications consume a module. Which types reach its public API? Can a consumer actually compile and run with only the files you intend to ship?

These tests are optional. The normal scan only reads application sources. Run the examples from the root of a trusted ESM checkout with the [starter dependencies](README.md).

## Share the list of sources

Suppose `src/paint/brush.ts` contains `export const color = () => "green"`. Define the portable module once in `tools/architecture/rules/paint.ts`.

```ts
import { definePortableModule } from "../definitions/portable.public.ts";
import { defineRules } from "../definitions/rules.public.ts";

export const paint = definePortableModule({ files: ["src/paint/brush.ts"] });

export const paintRules = defineRules("forbid-import", {
  "paint/portable": {
    ...paint.imports,
    message: "Keep paint usable outside the editor.",
  },
});
```

Import `paintRules` in [project.ts](project.ts) and add it to `rules`. Keep specific rules before broader ones. `paint.imports` supplies both `from` and `target`. This checks types and runtime imports. An allowed local import must resolve to a file in the list. Add `dependencies: ["palette"]` to allow the exact external package name and link that installed dependency into the consumer. Subpaths and local aliases to other files remain restricted.

## Compile and run a consumer

Create `fixtures/consumer.ts`. The test copies this file to the **root** of a temporary project, so its relative imports start there. Keep this fixture out of the application's own TypeScript build if it uses a different layout.

```ts
import { color } from "./src/paint/brush.ts";

if (color() !== "green") throw new Error("Unexpected brush color.");
```

Create `tools/architecture/rules/paint.test.ts`.

```ts
import { testConsumer } from "../verification/consumer.public.ts";
import { testDeclarations } from "../verification/declarations.public.ts";
import { paint } from "./paint.ts";

testDeclarations({ entries: paint.files });
testConsumer(paint, { entry: "fixtures/consumer.ts", runtime: "node" });
```

```sh
node tools/architecture/check.ts
node --test tools/architecture/rules/paint.test.ts
```

- [`testDeclarations`](verification/declarations.public.ts) emits declarations in memory and follows relative references reachable from each entry. A private implementation dependency that disappears from the emitted types is fine. An inferred type that exposes it produces the path to the dependency. For a larger module, select just its public entries with `entries: ["src/paint/api.public.ts"]` or `entries: { under: "src", marker: "api.public.ts" }`. No match fails the test. `allowPackages: ["palette"]` allows that package and its subpaths in public types.
- Declaration checks use a separate strict ES2024 compiler with bundler resolution and no ambient type packages. The selected sources must typecheck. The test does not inherit application aliases or a local `tsconfig.json`. A relative reference to a file missing from the emitted declarations fails.
- [`testConsumer`](verification/consumer.public.ts) runs a strict NodeNext typecheck with ES2024 and DOM libraries. Every declared source must be loaded. Missing and unused sources fail. For workspace imports, supply `workspaces: ["packages/paint"]` to copy its manifest and link its package name to the staged directory.
- Use `runtime: "node"` for Node-compatible imports with explicit extensions such as `./src/paint/brush.ts`. Omit `runtime` for typechecking alone, or use `runtime: "tsx"` for a project that already supplies the `tsx` loader. Both of these modes use standard NodeNext specifiers such as `./src/paint/brush.js` for the TypeScript source above.
- The temporary directory must have no ancestor containing `node_modules`. The test links dependencies from the checkout. Run trusted fixtures only. The temporary copy provides no OS sandbox.

For a custom assertion use `inspectDeclarations` to get `{ entry, route, specifier }[]` or `verifyConsumer` to check immediately. Both accept the same inputs as their test helpers. [`createFixture`](definitions/testing.public.ts) creates a disposable checkout for a negative case. This example belongs in `tools/architecture/rules/types.test.ts`.

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createFixture } from "../definitions/testing.public.ts";
import { inspectDeclarations } from "../verification/declarations.public.ts";

test("a private dependency can surface through an inferred return type", () => {
  using fixture = createFixture({
    files: {
      "node_modules/ink/index.d.ts": "export class Pen { draw(): void }",
      "src/brush.ts": 'import { Pen } from "ink"; export const make = () => new Pen();',
    },
  });
  const leaks = inspectDeclarations({ root: fixture.root, entries: ["src/brush.ts"] });

  assert.deepEqual(leaks, [{ entry: "src/brush.ts", route: ["src/brush.ts"], specifier: "ink" }]);
});
```

`createFixture` also accepts `inventory: "git"` and `dependencies: ["ink"]`. The latter links an installed package from `root`, which defaults to the current directory. `using` cleans up the checkout even when the assertion fails.

## Check existing Oxlint rules

If your project already uses Oxlint, test its real configuration in `tools/architecture/rules/lint.test.ts`. This example assumes `"no-debugger": "error"` in `.oxlintrc.json`. Use the code from your linter's JSON output.

```ts
import { testLint } from "../verification/lint.public.ts";

testLint({
  files: {
    "src/editor/debug.ts": "debugger;",
    "src/editor/view.ts": "export const title = 'Paint';",
  },
  errors: [{ file: "src/editor/debug.ts", code: "eslint(no-debugger)" }],
});
```

[`testLint`](verification/lint.public.ts) runs the project's installed Oxlint on temporary sources using its explicit config. Set `config` for another path. The test checks the number of files and matches every error once by file and code. Add `help` to require a substring in the help text. Use `errors: []` to require a clean result. Warnings are ignored. `verifyLint` runs the same check immediately. This helper requires a trusted configuration and any plugins it uses.

## Customize the CLI advice

Keep the standard `check.ts` for automation. An optional command in `tools/architecture/inspect.ts` can use project vocabulary.

```ts
import { runChecker } from "./definitions/cli.public.ts";
import { defineMessages } from "./definitions/messages.public.ts";

const messages = defineMessages({
  private_import: ({ to, direct }) =>
    to?.owner && direct ? `Use the public API of ${to.owner} for ${direct.specifier}.` : undefined,
});

process.exitCode = await runChecker({
  project: () => import("./project.ts"),
  format: "compact",
  messages,
});
```

Run `node tools/architecture/inspect.ts --json`. The extra `displayMessage` sits beside the original `message`, `code`, location, `ruleId` and any nested `boundary`. Set `messageKey: "originalMessage"` only to preserve a client expecting that field. Use `--details` for signature reviews in compact text. Exit codes stay the same.

[`defineMessages`](definitions/messages.public.ts) takes a string or a synchronous callback per diagnostic code. Return `undefined` for the default wording. `from` and `to` describe the source and reported target. `dependency` is the unique import at the reported position, possibly the first hop of a cycle. `direct` exists only when that import leads to the reported target. `ambiguous` flags multiple imports at that position. The callback receives detached facts. It cannot change which issues the checker reports.
