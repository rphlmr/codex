# Write a local architecture rule

Use the [decisions guide](DECISIONS.md) to pick an import or declaration that should fail and its closest allowed neighbor. Find the owning feature with `node tools/architecture/check.ts --explain src/orders`. Check whether an existing rule already covers it.

## Test ownership first

For a custom project, [choose a layout](README.md#choose-a-layout) in
[project.ts](project.ts). Check the layout before adding local restrictions.
The [working example](examples/layout.test.ts) tests both a layered owner
and a permitted dependency on another file in the same layer.

Put a test beside `project.ts`. Import that project so the test uses the same
conventions and rules as the CLI. This example checks the starter.

```ts
import { testLayout } from "./definitions/testing.public.ts";
import project from "./project.ts";

testLayout(project, {
  name: "the cart resolves the catalog contract through the local alias",
  files: {
    "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "catalog/*": ["./src/catalog/*"] } } }),
    "src/cart/total.ts": 'import type { Price } from "catalog/contract";',
    "src/catalog/contract.ts": "export type Price = number;",
  },
  imports: [
    {
      file: "src/cart/total.ts",
      specifier: "catalog/contract",
      phase: "type",
      resolution: "source",
      target: "src/catalog/contract.ts",
    },
  ],
  expect: {
    "src/catalog/service.ts": { owner: "src/catalog", role: "internal" },
    "src/catalog/contract.ts": { owner: "src/catalog", role: "entry" },
    "src/cart/total.ts": { owner: "src/cart", usage: "production" },
    "src/composition/start.ts": { owner: "src/composition", composition: "src/composition" },
  },
});
```

Run `node --test tools/architecture/project.test.ts`. Each key in `expect`
creates an empty file in one shared fixture. Supply extra `files` for package
manifests, marker files or source contents. An expected file missing from the
inventory fails the test. Each expectation needs an `owner`, including `null`
for a shared file. You can also check `role`, `usage`, `workspace` and `composition`.
For `workspace`, the root package is `""` and a file outside packages has `null`.

Add `imports` when the rule depends on an alias or package entry. For each
`file` and written `specifier` in the list, the fixture must produce exactly
those resolutions and phases. Order is irrelevant. Duplicates count. Other
imports are ignored by this assertion. The target is a project path or
`null` for an import with no resolved file. Compare the fixture to
`node tools/architecture/check.ts --trace-imports src/cart` in the real app.
A missing mapping can leave a bare alias classified as `external`.

Use `testProject` on the same project to check the actual findings. Start with a permitted import that should stay
clean. Include nearby siblings and the case where a public entry is absent.
The checker already handles private imports, startup, test access, package
exports and cycles. Adding a local restriction over one of these changes the
reported diagnostic into a named restriction with the native finding in `boundary`.

To exercise an installed app with its actual aliases and existing debt,
[use testAdoption](ADOPTION.md#test-adoption-on-the-real-checkout). Run
[the browser cases](DECISIONS.md#test-every-browser-app) for each application
covered by the policy.

## Add a rule

1. Copy [orders.ts](examples/orders.ts) into `rules/` beside `project.ts`.
2. Choose a stable id such as `orders/no-direct-disk`. Write a message telling the author where the code belongs. A member restriction should name the original exported member.
3. Register the group in your project's ordered `rules` array. Keep your other settings. A rule file on disk alone has no effect.

Here is the starter [project.ts](project.ts) with the group registered.

```ts
import { defineProject } from "./definitions/project.public.ts";
import { orders } from "./rules/orders.ts";

export default defineProject({
  coding: { noLintDisable: true, maxParameters: 2 },
  rules: [orders],
});
```

Save this test as `rules/orders.test.ts`. Import your actual project. The test
must fail if you remove `orders` from the registered groups. Exercise a nearby
allowed file, a different phase and a file outside the rule's scope.

```ts
import project from "../project.ts";
import { testRule } from "../definitions/testing.public.ts";
import { orders } from "./orders.ts";

testRule(orders, {
  project,
  id: "orders/no-direct-disk",
  valid: [
    { "src/orders/storage.ts": 'import { readFileSync } from "node:fs";' },
    { "src/orders/load.ts": 'import type { readFileSync } from "node:fs";' },
    { "src/cart/load.ts": 'import { readFileSync } from "node:fs";' },
  ],
  invalid: [
    {
      files: { "src/orders/load.ts": 'import { readFileSync as read } from "node:fs";' },
      at: [{ file: "src/orders/load.ts", line: 1 }],
    },
  ],
});
```

```sh
node --test tools/architecture/rules/orders.test.ts
npx tsc -p tools/architecture
node tools/architecture/check.ts --json src/orders
node tools/architecture/check.ts
```

With `--isolate-deps`, replace the `npx tsc` command with
`node tools/architecture/node_modules/typescript/bin/tsc -p tools/architecture`
to use the tool's compiler.

## Choose the obligation

All [definitions](definitions/rules.public.ts) are keyed by id. A group can mix rule kinds. Each key keeps its specific kind, fields and callback types. TypeScript suggests the available fields once you set `kind`. The rule id appears in tests, CLI output and the `ruleId` field of JSON diagnostics. The engine `code` identifies the kind of finding.

| `kind`                 | Required details besides `message` | Meaning                                                                                             |
| ---------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| `forbid-import`        | `target`                           | Reject matching dependencies. Optional `members` and `phase` restrict the check.                    |
| `forbid-global`        | `names`                            | Reject selected global accesses. Local bindings are tracked separately.                             |
| `keep-private`         | `from`                             | Reject public entry files in this scope.                                                            |
| `require-registration` | `target`, `registry`               | A file declaring a matching runtime dependency must itself be imported at runtime by this registry. |

[Examples for globals, private entries and registrations](examples/features.ts) have [working tests](examples/features.test.ts). Each test uses real files in a temporary project and the normal resolver. The default ownership checks still apply.

- `forbid-import` can separate runtimes inside one feature. In the [browser example](examples/runtime.ts), files ending in `.client.ts` or `.client.tsx` cannot import `.server.ts` or `.server.tsx` files directly at runtime. An unmarked intermediary can still load server code. Check transitive behavior in the browser build. The [tests](examples/runtime.test.ts) cover alias resolution, a relative path, a permitted type import and a server caller. Adjust the suffixes to match the application.
- `forbid-global` accepts a list of exact names or a [pattern for global names](SELECTORS.md#match-a-global-name). Use `names: matches(/^kiosk(?:Printer|Scanner)$/)` to catch `window.kioskPrinter` while allowing `window.addEventListener`.
- `keep-private` reports a forbidden entry. Under default ownership, adding `adapters/api.public.ts` still makes `adapters/` its own feature. A parent importing `adapters/load.ts` may now get a second finding. The [combined case](examples/features.test.ts) checks both.
- `require-registration` checks that the registry loads the declaring module at runtime. A type-only import cannot do this. Registration grants no access to private files. For a public task, declare it in `queue.public.ts` and import that file in the registry. A re-export or an alias of an imported value can also violate the public API check.
- By default, a missing registry fails when there are declarations to register. Use `when: "registry-exists"` only if some projects intentionally omit the registry. An existing registry is always checked, including outside a scoped report.

## Test the project you ship

By default `testRule` runs the selected definition in isolation with the standard layout. Pass `project` alongside `id` to check the rule as registered, with its real ownership decisions and priority. Import the same rule group in the test and in `project.ts`. An unregistered rule or a different definition with the same id fails the test.

The project is resolved anew in each temporary directory. The test helpers detect a static Git inventory automatically. For a project factory that chooses Git at runtime, set `inventory: "git"` on the test. Use `scope` to limit the report while keeping every file available for resolution.

Tests compare the exact list of findings in report order. They check the engine code, rule id, file, line and any other boundary on the same import. When the rule deliberately masks a private import, add `boundary: "private_import"` to that location. Include the target file in the fixture. A missing dependency has a different boundary.

Use [`testProject`](examples/wiring.test.ts) to test a built-in check, a combination of rules, or a factory that creates rule groups for each run. Give the case a `name` and include `code` on each expected finding. Include `ruleId` for named rules. The startup example allows `app/start/main.ts` to load a service and rejects the same import in `app/start/other.ts`.

A `valid` case requires zero violations and zero reviews. An `invalid` case
requires the exact violations listed in `at` and zero reviews. When a
convention needs a human check, add a `review` case to `testProject` with
`files` and the expected `at` locations. The test requires those reviews
and zero violations. See [the three outcomes](examples/conventions.test.ts).
For a fixture that should produce both violations and reviews, use
`createFixture` and assert both arrays from `project.inspect({ root: fixture.root })`.

## Select the source and target

- `from` selects the source being checked. For imports this is the importer. Omitting `from` applies the rule everywhere.
- `files({ under: "src/orders", except: ["src/orders/storage.ts"] })` includes descendants and exempts one exact source. Exceptions apply only to this rule. Use `{ under: "src/orders/adapters" }` for a subtree, `{ basename: "operations.public.ts" }` for one filename at any depth, or `{ endsWith: "operations.public.ts" }` to include prefixes too.
- `target: "node:fs"` checks the exact import name or resolved path. The bare name `fs` and the name `node:fs/promises` are distinct. `moduleRef("src/orders/read.public.ts", "@shop/orders/read")` checks the resolved file or the original public specifier, including failed resolution.
- `phase: "runtime"` excludes erased imports. With `members` the matcher checks the phase of each member, including aliases and mixed imports. Omitting `phase` includes type imports.
- The first matching import rule explains that edge. Keep specific rules before general rules. The underlying ownership violation is preserved in `boundary`. Duplicate ids across groups fail configuration. Keep each group separate when composing them.

## Group rules of the same kind

Use `defineRules("forbid-import", { ... })` to set the kind once. This works for each of the four kinds. Keep the scope, phase and advice beside each id. Use `defineRules({ ... })` for a mixed group.

Here only the two order adapters can load the database or Node builtins at runtime, with a specific exception for `node:path`.

```ts
import { defineRules } from "../definitions/rules.public.ts";
import { files, imports, pathsUnder } from "../definitions/selectors.public.ts";

const adapters = pathsUnder("src/orders", ["store.ts", "archive.ts"]);
export const orders = defineRules("forbid-import", {
  "orders/no-storage": {
    from: files({ under: "src/orders", except: adapters }),
    target: imports({
      anyOf: [{ builtin: true }, { packages: ["@shop/database"] }],
      except: [{ specifier: "node:path" }],
    }),
    phase: "runtime",
    message: "Read order data through store.ts or archive.ts.",
  },
});
```

See [the runnable example](examples/imports.test.ts) for the corresponding tests and a restriction between owners. The [selector reference](SELECTORS.md) covers path resolution, roles, layers, owner markers and exceptions. For an unusual condition, `target` also accepts a synchronous boolean function of `{ from, to, dependency }`. The resolved source `to` can be null.

## Share the scope of several import rules

Use `restrictImports` if several imports have the same source directory and phase. `except` applies to one id. Here the bridge may import the transport. Every file in the directory, including the bridge, must use the injected clock.

```ts
import { restrictImports } from "../definitions/rules.public.ts";
import { definePaths } from "../definitions/selectors.public.ts";

const ui = definePaths("src/editor", { bridge: "bridge.ts" });
export const editor = restrictImports(
  { under: "src/editor", phase: "runtime" },
  {
    "editor/no-transport": {
      target: "transport",
      except: [ui.bridge],
      message: "Send requests through bridge.ts.",
    },
    "editor/no-clock": {
      target: "node:timers",
      message: "Use the editor clock.",
    },
  },
);
```

Add `editor` to the `rules` array in `project.ts`. Omit `phase` to include type dependencies. Use `definePaths` for named paths you want to reference individually. Use `pathsUnder` for a list.

## Other decisions

| Decision                          | Authoring API                                                                                                                                                                           |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feature folders and startup sites | Use the [layout](README.md#choose-a-layout) in `defineProject` and [test the expected owners](examples/layout.test.ts).                                                                 |
| Ownership beyond defaults         | [`layout.ownership`](SELECTORS.md#use-the-complete-inventory) accepts feature, folder and layer strategies.                                                                             |
| Approved startup edges            | Use exact `allowWiring` pairs. [defineWiring](definitions/wiring.public.ts) requires both endpoints, which can be exact files or selectors. An optional `resolution` narrows the grant. |
| Complete Git inventory            | `inventory: { source: "git" }` includes tests as targets. Select implementation files from the same inventory with `rules: ({ markedOwners, inLayer }) => …`.                           |
| Portable module or public types   | [Define one source list and verify it](VERIFICATION.md) with `testConsumer` and `testDeclarations`.                                                                                     |
| CLI wording or lint configuration | [Customize advice or test an existing linter](VERIFICATION.md) separately from the rule definitions.                                                                                    |
| Standard naming and lint rules    | Keep ordinary filename linting in the linter. Set `coding.kebabCasePaths` only when all path segments need the check.                                                                   |

The default project uses filesystem discovery. Add `inventory: { source: "git" }` when the set of checked files should come from Git. Both modes support the same ownership definitions and rule factories. The root is chosen at invocation time, including `--root`.

```ts
import { defineProject } from "./definitions/project.public.ts";

export default defineProject({
  inventory: { source: "git" },
  layout: {
    rootWorkspace: "package",
    production: "all",
    publicEntries: "standard",
    ownership: [
      { under: "src/services", by: "layer", layers: ["domain", "application", "adapters"] },
      { under: "src/jobs", by: "folder", groups: ["scheduled"] },
    ],
    composition: ["src/startup"],
  },
});
```

A scoped report still needs the entire graph. Run the full scan after changing a selector, a rule's precedence, an ownership definition or a registry.
