# Check your architecture

Run from the application root. Edit [project.ts](project.ts) to change the
policy. The checker reads application source without executing it. Your
local policy and its imports are trusted TypeScript code.

Start with [the decisions guide](DECISIONS.md). You can run the [first policy test](#try-a-decision-before-writing-app-code)
in an empty repo after installation. With source files, run
`node tools/architecture/check.ts --discover` to see real examples. Test
the intended boundaries before choosing a CI command. If you have browser
code, [test every app](DECISIONS.md#test-every-browser-app).

Keep the plain command in CI when it passes. With existing debt,
[try a real fix and verify that removing a rule breaks a test](ADOPTION.md#test-adoption-on-the-real-checkout)
before you [record a baseline](ADOPTION.md).

```sh
node tools/architecture/check.ts
node tools/architecture/check.ts --explain src/catalog
node tools/architecture/check.ts --trace-imports src/cart
node tools/architecture/check.ts --json src/cart
```

Use Node.js 24.24+ for the checker. If this directory contains the
private manifest created by `--isolate-deps`, install the application's
dependencies as usual, then run `npm ci --prefix tools/architecture --ignore-scripts`.
Skip the dev dependency changes below. Typecheck that copy with
`node tools/architecture/node_modules/typescript/bin/tsc -p tools/architecture`.

The default copy uses the application's ESM setup. Tested with `typescript@7.1.2`
and `zod@4.6.7` as dev dependencies. The checker imports `typescript/sync`,
`typescript/ast` and `typescript/fs`. An older TypeScript compiler without
those entry points cannot run it. For a fresh project, use

```sh
npm install --save-dev --save-exact typescript@7.1.2 zod@4.6.7 @types/node@26.6.12
npm pkg set 'scripts.check:architecture=node tools/architecture/check.ts'
```

Use `npx tsc -p tools/architecture` to typecheck the tool with Node types.
Keep the application build scoped to application sources. With source files
in place, run `npm run check:architecture -- --discover`. A scan with no
implementation files exits with code 2 and suggests the first file to add.

## Try a decision before writing app code

Save this as `tools/architecture/project.test.ts` beside the starter.
The fixture creates the example files in a temporary directory.

```ts
import { testProject } from "./definitions/testing.public.ts";
import project from "./project.ts";

const catalog = { "src/catalog/contract.ts": "", "src/catalog/db.ts": "" };
const cart = "src/cart/item.ts";

testProject(project, {
  name: "the cart uses the catalog contract",
  valid: [{ ...catalog, [cart]: 'import "../catalog/contract.js";' }],
  invalid: [
    {
      files: { ...catalog, [cart]: 'import "../catalog/db.js";' },
      at: [{ file: cart, line: 1, code: "private_import" }],
    },
  ],
});
```

Run `node --test tools/architecture/project.test.ts`. Change the private
import in the rejected example to the public one. The test should fail.
Restore the rejected example and run your policy tests in CI.

## Check the layout before adding rules

The starter works without Git or a layout declaration. If your project has
its own feature boundaries, start with [a complete layout](examples/layout.ts)
and [its tests](examples/layout.test.ts). Copy the `layout` block into
[project.ts](project.ts). In your tests import your real `project.ts`.

1. Pick two sibling features, one public entry and a file shared by both.
2. Use `testLayout` to assert the owners. Include a shared file with `owner: null`
   if it belongs to no feature. Check the visibility of files that look public.
3. Use `testProject` to try the closest allowed and forbidden imports. The
   [layout guide](#choose-a-layout) explains what the checker already enforces.

Run `node tools/architecture/check.ts --explain path/to/feature` against your
application. A wrong owner can change private imports, exceptions and cycles
at once. Fix the layout before adding an exception to an individual rule.

## Write and test a rule

Start with the [authoring guide](AUTHORING.md). The [order example](examples/orders.ts) limits a runtime import to a storage adapter. Its [tests](examples/orders.test.ts) exercise an allowed source, a type-only use and a renamed binding. The [startup example](examples/wiring.test.ts) checks both an approved caller and a rejected neighbor. The examples stay inactive until you import them in `project.ts`.

To check direct imports between browser and server files in the same feature, adapt the
[runtime rule](examples/runtime.ts) and its [tests](examples/runtime.test.ts).
They check what an alias resolves to and allow type-only imports.

For package families, owner changes, layers and exceptions, see the [selector reference](SELECTORS.md) and [import group tests](examples/imports.test.ts).

For a module that must run outside this project, follow the [verification guide](VERIFICATION.md). It shows how to share one file list between an import rule and a consumer test. It also covers emitted types, existing Oxlint rules and custom CLI messages. These checks are opt-in.

```sh
node --test tools/architecture/examples/*.test.ts
```

## What counts as a feature?

```text
src/
  catalog/
    contract.ts       public types, schemas and inputs
    service.ts        private I/O, created with injected dependencies
  cart/
    contract.ts       public input, may import the catalog contract
    total.public.ts   public function, receives its catalog via the input
  composition/
    main.ts           creates the catalog and passes it to the cart
```

A feature owns its implementation. Other features can import its
`contract.ts` and `*.public.ts` files. Importing `catalog/service.ts` from
the cart fails even through a path alias, re-export or `import type`.
A nested public file creates another feature. For example, adding
`catalog/pricing/contract.ts` makes pricing independent of its parent.

Each immediate subdirectory of the project or a workspace is a feature.
The same applies under `src/`, `features/`, `modules/` and `domains/`,
including `src/features/`, `src/modules/` and `src/domains/`.
The closest owner wins. The public naming rule supports JS, TS, JSX,
TSX and the corresponding CommonJS and ESM file extensions.

```text
$ node tools/architecture/check.ts --explain src/catalog
src/catalog/contract.ts | feature src/catalog | public | production | root package
src/catalog/service.ts | feature src/catalog | private | production | root package
```

With the starter, declare public functions at their definition and pass
arguments explicitly. A public entry that re-exports a binding, exports a list or assigns
`export const search = internalSearch` to an imported function fails.
Direct CommonJS assignments and static
members of `module.exports = { search }` are checked too.
A direct type rename is allowed by default. Set
`conventions.publicTypeAliases` to `"forbid"` to flag it. Explicit type
re-exports always fail at public entries.

## Conventions and invariants

Define each decision once in [project.ts](project.ts). A convention says
what a project accepts. An invariant is a check the engine still performs
for every project, given its layout and inventory.

| Project decision                                                                | What the engine still checks                                                                                            |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `layout.publicEntries` identifies the public files.                             | The same classification drives visibility and nested feature markers. A re-export permission cannot make a file public. |
| `conventions.allowReexports` names bindings a public entry can publish.         | The import must still respect privacy, package exports, test isolation, startup access, cycles and local rules.         |
| `conventions.reviewDynamicImports` identifies a computed call for human review. | Every computed load in scope produces a violation or a review. An unknown target never becomes a resolved dependency.   |

Omit `conventions` to keep the starter behavior. A library that publishes
the same function from two entries can opt in locally.

```ts
import { defineProject } from "./definitions/project.public.ts";
import { files } from "./definitions/selectors.public.ts";

export default defineProject({
  conventions: {
    allowReexports: [
      {
        entry: files({ only: ["src/paint/pen.public.ts", "src/paint/brush.public.ts"] }),
        from: "src/paint/palette.ts",
        members: ["mix"],
      },
    ],
    reviewDynamicImports: [
      {
        file: "src/paint/preview.ts",
        kind: "import",
        reason: "Check that preview loads a theme from the current build directory.",
      },
    ],
  },
});
```

### Publish a named binding

`entry` accepts an exact source path or a [file selector](SELECTORS.md).
`from` is the exact resolved source path, even when the import uses an
alias or a `.js` suffix. The example accepts `export { mix } from "./palette.js"`
and `import { mix as blend } from "./palette.js"; export { blend as mix }`.
Every item in a statement must directly name an imported binding and
retain its public name. Adding `reset` to that list fails.

Wildcards, namespaces, default exports of imported bindings, public
renames, indirect assignments, local lists, CommonJS forwarding and
explicit type re-exports remain subject to the starter checks. The
checker matches the immediate resolved module and the import syntax.
Use typechecking and [consumer tests](VERIFICATION.md) to verify what
that module actually exports.

### Review a computed load

Use an exact `file`, `kind` (`"import"` or `"require"`) and a `reason`.
One computed call of that kind in the file produces a visible
`dynamic_import` review. Two such calls both fail. A different file or
call kind needs its own decision. Literal imports always use the resolver.

The review follows the file and call kind through edits. Replacing the
only expression still requires a human check. Test which module the
application loads at runtime. Both CLI formats show the review even
without `--details`. A review alone exits with code 0.

Run the [example tests](examples/conventions.test.ts) with
`node --test tools/architecture/examples/conventions.test.ts`. They check
the allowed name, a private import, an extra export and a second load.

## Who may create a service?

Startup code in `src/composition/` can request access to a private service.
Approve each import in `allowWiring`. Paths name the **resolved source
files** relative to the project root, even if the import uses an alias or
a `.js` suffix. An unapproved startup import prints a suggested pair.
Review it before adding it.

```ts
allowWiring: [
  { from: "src/composition/main.ts", to: "src/catalog/service.ts" },
],
```

Only that file may use that exception. Leaving the startup folder for
a private service needs approval even inside the same feature. Imports
between files in the same startup folder are local. A pair between two ordinary
features grants no access. A bootstrap outside the startup directory
also needs an explicit pair to import a public startup entry. Test,
workspace, cycle and project rules still apply.

For a workspace export, use the same startup directory in `layout.composition`
and in the permission. The [workspace example](examples/wiring.test.ts)
allows one caller to load a declared package export. It tests that a relative
path to the same file and a second caller both fail.

```ts
const startup = "packages/shop/src/start";
// In defineProject, set layout.composition to [startup] and pass this as allowWiring.
const allowWiring = defineWiring([
  { from: "apps/portal/src/main.ts", to: files({ composition: startup }), resolution: "package_export" },
]);
```

The checker already rejects unapproved imports into startup code. A second
`forbid-import` rule for that directory would also reject the approved
export. Add a rule only if it expresses a separate restriction.

## Choose a layout

Omit `layout` to use the starter. For a project with its own conventions,
declare all five decisions together. This replaces the starter directories,
including the implicit `src/` and `src/composition/` conventions.

```ts
import { defineProject } from "./definitions/project.public.ts";

export default defineProject({
  layout: {
    rootWorkspace: "package",
    production: "all",
    publicEntries: "public-only",
    ownership: [{ under: "app/areas", by: "feature" }],
    composition: ["app/start"],
  },
  allowWiring: [{ from: "app/start/main.ts", to: "app/areas/catalog/service.ts" }],
});
```

| Decision        | Meaning                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rootWorkspace` | `"package"` treats the root as a package. `"container"` leaves files outside nested workspace packages without a package.                                                                                                                                                                                                                |
| `production`    | `"all"` applies production checks throughout. A list such as `["apps", "packages"]` makes everything outside those directories tooling. Tools stay in the graph and may use fixtures.                                                                                                                                                    |
| `publicEntries` | `"standard"` recognizes `contract.ts` and `*.public.ts` in supported JS and TS variants. `"public-only"` recognizes only the named `*.public.*` modules. For an exact naming rule, use `matches(/\.public\.tsx?$/)` from [selectors](definitions/selectors.public.ts). The same decision controls visibility and nested feature markers. |
| `ownership`     | Give each root one strategy. The most specific root wins. Elsewhere only a public entry can mark a feature. Use `[]` when only public entries should establish owners.                                                                                                                                                                   |
| `composition`   | List every startup directory. Use `[]` when none exists. Grant individual imports in `allowWiring`.                                                                                                                                                                                                                                      |

### Choose the owner of a file

| What the project does                                                                                                                                               | Ownership declaration                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Each direct child owns its files before a public entry exists. A nested public entry starts a child feature. Files directly inside the root belong to the root.     | `{ under: "app/areas", by: "feature" }`                                                          |
| A folder owns its subtree even when a nested file is public. Named groups defer ownership to the next child. `stopAt` keeps a technical folder with its parent.     | `{ under: "jobs", by: "folder", groups: ["scheduled", "scheduled/hourly"], stopAt: ["shared"] }` |
| A feature owns its technical layers and adjacent files. The first matching layer gives its parent ownership. A standalone top-level folder keeps its whole subtree. | `{ under: "services", by: "layer", layers: ["logic", "storage"], standalone: ["startup"] }`      |

Supply the **parent** of sibling features. For example, `app/areas/cart`
and `app/areas/catalog` share the declaration `under: "app/areas"`. Use
[`inLayer`](SELECTORS.md#use-the-complete-inventory) in rules that target
a technical layer at any depth. It uses the same winning root as the owner.
Nested roots replace their parent's strategy, including `stopAt`. Use a
group when a nested family shares the same technical folders. Use
`standalone` to keep a startup subtree together even if it contains a layer name.

### Keep the starter and add folders

If all starter conventions still apply, use
`layout: { extend: { featuresIn: ["app/areas"], wireServicesIn: ["app/start"] } }`.
Either list can be omitted. An extension and a complete layout are mutually exclusive.

### Migrating an older project

Move `publicTypeAliases` into `conventions` when adding a module convention.
The existing top-level setting still works on its own. Mixing the two
forms in one policy is an error.

For low-level presets, use `type Custom = Architecture & { … }` when
adding fields to your own derived type. `Architecture` and `ProjectOptions`
use a union to check the exclusive choice, so an interface cannot extend
them directly. Each explicit permission list replaces the corresponding
list in an inherited preset. Use `[]` to clear it.

Move flat options in `defineProject` into `layout`. Additive `featuresIn` and
`wireServicesIn` lists move to `layout.extend`. For an exact layout, replace
`featuresIn.only` with one `by: "feature"` root per directory and place any
folder and layer strategies in the same `ownership` array. Move
`wireServicesIn.only` to `composition`. Set `rootWorkspace` explicitly, use
`publicEntries` for `isPublicFile` and choose the production directories
whose complement was previously selected by `isTool`. The low-level
[native policy](engine/config/contract.ts) still accepts custom `owner` callbacks.

## Reading the result

The plain command always reports strict results. It ignores any baseline.
[Discovery and regression checks](ADOPTION.md#automation) have their own
exit conditions and add an `adoption` field to JSON.

| Exit | Meaning                                                                                           |
| ---- | ------------------------------------------------------------------------------------------------- |
| `0`  | All checks in scope passed. Reviews may need a human decision.                                    |
| `1`  | At least one violation was found.                                                                 |
| `2`  | The scan could not finish. Check stderr for a missing dependency, invalid policy, path or source. |

A path narrows the findings. Both incoming imports and cycles through files
outside the selection still count. Selecting a public file also checks
imports involving its owner. Run a full check after moves, deletions or
changes to the policy or workspace manifests. `--root DIRECTORY` changes
the application under inspection and keeps the policy beside this command.

JSON contains `files` and `imports` for the entire graph, `issues`, and
`reviews` when present. `--explain --json` adds the selected `sources`.
`--trace-imports --json` adds `dependencies` for imports **from** the selected
files. Each record includes the written specifier, phase, resolution, target,
source location and selected members. Incoming violations stay in `issues`
even when their importer is outside the trace. Both flags work together.
Named findings include a stable `ruleId` alongside the engine `code`. Lines and UTF-16 columns start at one.
A `private_import` includes the resolved `target` and a `remedy`.
For a `package_boundary`, check the import and its target before changing
any manifest. The [workspace adoption example](ADOPTION.md#keep-workspace-apis-intact)
shows how to protect existing consumers.

The checker finds both file cycles and feature cycles. If the catalog
service imports the cart contract and the cart imports the catalog contract,
the two features depend on each other even if the files have no cycle.
The report includes a closed path and its runtime or type phase. An inline
`import { type Item }` may preserve a side effect. A standalone `import type`
erases the edge at runtime.

## Coding rules

The starter [project.ts](project.ts) explicitly enables `noLintDisable` and
`maxParameters: 2`. Writing `defineProject({})` leaves all coding checks off.
Keep the `coding` block when replacing the layout if you want the same checks.
Run `--discover` to see how many files each check covers.

| Rule             | Behavior                                                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kebabCasePaths` | Use `"strict"` for names like `price-list.public.ts` in every path segment. Use `true` or a source predicate to also allow routing names like `[id]`, `$id`, `_index` and `(group)`. A predicate limits the check to matching files. |
| `noLintDisable`  | Reject ESLint and Oxlint disable comments. Strings and JSX text are ignored.                                                                                |
| `maxParameters`  | Allow two positional parameters. A TypeScript `this` parameter is excluded. A numeric limit can include zero. Use `false` to disable it.                    |

Callbacks, decorated parameters and certain inherited signatures can
need a fixed number of arguments. These appear as non-blocking reviews.
Local helpers inside callbacks still receive the normal check.

## Project rules

Groups in `defineProject({ rules: [orders, shipping] })` run in declaration order. Use
[defineRules](definitions/rules.public.ts) to name each decision. The first matching import
rule supplies the strict message and `ruleId`. For member restrictions, the baseline
uses the first applicable rule for each forbidden binding. A violation on the same edge remains in `boundary`.
Use the same fields for a literal target and a predicate over a resolved import.
Treat scan inputs as read-only. Source, dependency and selection records are
frozen. A callback that needs to sort members should use a copy or `toSorted`.
Local policy code is trusted and runs in the checker process.
Pass your imported `project` to `testRule` to check a rule by id and verify its registration. Use `testProject` when one change
can trigger multiple rules or affect ownership.

| Project option           | Decision                                                                                                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `layout`                 | [Choose the project conventions](#choose-a-layout) in one place.                                                                             |
| `conventions`            | [Set module conventions](#conventions-and-invariants) for named re-exports, public type aliases and computed loads.                          |
| `inventory`              | Use `{ source: "git" }` to include tracked and new non-ignored sources. `exclude` lists project-relative directories.                        |
| `rules`                  | Register ordered groups or [select layers and owner markers](SELECTORS.md#use-the-complete-inventory) from the full inventory in a callback. |
| `allowWiring`            | Grant startup permissions with exact pairs, [selectors](definitions/wiring.public.ts) or a synchronous predicate.                            |
| `coding.explicitMembers` | Check explicit lower camel case members on objects with the named markers.                                                                   |
| `coding.reviewInterface` | Select interfaces whose signatures need a human review.                                                                                      |

The CLI also accepts a plain [native policy](engine/config/contract.ts) with `extends` and `overrides`.
Those fields belong to native policies. A named project composes groups using `rules`.

### Use the same graph in a custom check

Create a script beside [check.ts](check.ts) and run it from your project root.

```ts
import project from "./project.ts";

const report = project.inspect({ scope: process.argv.slice(2) });
console.log(report.issues, report.reviews);
process.exitCode = report.issues.length ? 1 : 0;
```

The synchronous API throws on an incomplete scan. `root`, `scope` and `signal` belong to the invocation. A project factory can supply a `files` list that
replaces discovery. Supply the entire application inventory, including test
targets and excluding the checker. `report.sources` records roles, owners
and workspaces. `report.dependencies` contains resolved targets and
selected members. `report.selected` holds the normalized paths in scope.

## Limits

- Discovery skips this checker directory, `node_modules`, `.git`, generated
  output at package roots, declaration files and symlinked directories.
  It includes untracked files. Imports into omitted local sources are
  reported. Test files and fixtures are indexed as targets only. Production
  code cannot import them or `*-test-support.ts` helpers.
- The nearest `tsconfig.json` or `jsconfig.json` supplies resolution settings.
  Workspace discovery uses the root manifest's `workspaces`. Cross-package
  imports must use declared exports resolving to scanned implementations.
  A `types` condition alone allows `import type`. Runtime imports and
  `require` need an entry for the corresponding runtime condition.
  Unknown bare specifiers are external. A legacy `baseUrl` alone can leave a
  local dependency external. Provide explicit `paths` matching the application
  and check them with `--trace-imports`. Validate bundler-only aliases separately.
- Literal imports, re-exports, import types and direct `require()` calls are
  checked. A local function named `require` is ignored. A local `require` created
  directly with `createRequire` from `node:module` or `module` is recognized
  through named, default and namespace imports. Computed module names are reported. Runtime loading, arbitrary
  value flow and wrapper semantics need additional tests.
- Global checks follow initializers within a file. Registry checks verify
  import edges. Keep tests for runtime registration, cancellation, permissions
  and effects. Compare full inventories, owners and diagnostics before
  replacing any existing checks.
