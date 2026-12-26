# Adopt the checker in an existing project

With a clean project, keep the strict check in CI. For existing debt,
check the inventory and [test the policy](#test-adoption-on-the-real-checkout)
before creating a baseline. Import the same [project.ts](project.ts) you run in CI.

## 1. Check what the scanner sees

Run the commands below from the application root with Node.js 24.24+.
If you copied with `--isolate-deps`, first run
`npm ci --prefix tools/architecture --ignore-scripts`. Keep the tool's
local manifest and lockfile in version control. Install the application's
own dependencies as usual so imports resolve the same way as in CI.

```sh
node tools/architecture/check.ts --discover
node tools/architecture/check.ts --discover --explain --json
```

Read the file and import counts first. Check that the apps, packages and
shared folders you expected are present. Pick a private file, a public
entry and a consumer. Inspect those paths with `--explain` in the strict
command. The starter groups features under `src/` and exposes `contract.ts`
and `*.public.ts`. A shared file can legitimately have no feature owner.

If ownership looks wrong, change [the layout](README.md#choose-a-layout)
and [test it](examples/layout.test.ts) before granting any exceptions.
If resolution looks wrong, check workspace declarations, exports, installed
dependencies and tsconfig paths. Validate representative allowed and
forbidden imports with [project tests](AUTHORING.md).

The text view shows up to eight recurring problems and twenty ownership
groups. JSON includes every group, public entry, dependency between owners,
issue and review. Use these examples to [decide which changes to allow](DECISIONS.md).

### Keep workspace APIs intact

Keep the application's `package.json` files unchanged during adoption.
Adding `exports` can hide paths used by other consumers, including tools
that load a config file or read a package's own `package.json`.

For a `package_boundary`, run `node tools/architecture/check.ts --trace-imports path/to/consumer.ts`.
Check the workspace link, the expected entry and any path alias. An
`undeclared` import can mean a missing export, a hidden subpath or a
different target. JSON preserves the original message for compatibility.
Check the consumer before considering a change to the package API.

For example, `import "@studio/labels"` may work through `main` alone.
The checker requires an explicit export. Include the reviewed occurrence
in the initial baseline. A second occurrence still fails, even for the
same package root. [Run the example](examples/adoption.test.ts) with
`node --test tools/architecture/examples/adoption.test.ts`.

Review a change to `exports` separately. Inventory consumers and subpaths,
test the type, import and require entry points they use, then check that
private paths stay private. Review the resolved occurrences before pruning.

### Test adoption on the real checkout

**1. Can the team fix the debt?** Pick a finding you want to fix.
If you see cycles through a package's own barrel, try importing the
defining module directly. Removing a lint comment alone leaves that
boundary untested.

**2. Would the tests catch a missing protection?** Choose a forbidden
change for each important rule, even one with no findings today.
[Check that the test fails](#check-that-the-test-can-fail) when you remove
that protection locally.

Save this example as `tools/architecture/adoption.test.ts`. Adapt the paths
and exact import text to your checkout. Here `view.ts` and `index.ts` form
a cycle, and `format.ts` defines the function the view needs. The second
case adds the first lint suppression to a file covered by `noLintDisable`.
If [your linter owns that check](DECISIONS.md#who-enforces-source-checks),
test the suppression there and choose another rule here.

```ts
import { testAdoption } from "./definitions/testing.public.ts";
import project from "./project.ts";

const file = "src/catalog/view.ts";
const directive = "// eslint-disable-next-line no-console";
const reject = { code: "lint_disable" } as const;

testAdoption(project, {
  name: "Catalog can break its cycle without allowing new lint suppressions",
  cases: [
    {
      file,
      replace: ['from "./index.js"', 'from "./format.js"'],
      expect: {
        repair: { code: "file_cycle", target: "src/catalog/index.ts", phase: "runtime" },
        resolvesTo: { target: "src/catalog/format.ts", phase: "runtime" },
      },
    },
    { file: "src/catalog/format.ts", append: `${directive}\nconsole.log("probe");`, expect: { reject } },
  ],
});
```

Run `node --test tools/architecture/adoption.test.ts` from the application root.
A lower total can hide a new `private_import`. Compare the consumer and the
new target with `node tools/architecture/check.ts --explain`.

- If each package owns all its internals, `{ under: "packages", by: "folder" }`
  in [layout.ownership](README.md#choose-a-layout) assigns them to the same
  package owner. [Test the owners](examples/layout.test.ts) and check that
  a neighboring package still cannot import that private file.
- If the files belong to different owners by design, use the public API.

If `view.ts` already contains `directive`, also try a duplicate and a
replacement at a constant count. Add these two cases to the same array.

```ts
{ file, append: directive, expect: { reject } },
{ file, replace: [directive, "// eslint-disable-next-line no-alert"], expect: { reject } },
```

#### Check that the test can fail

1. Start with passing tests. In a local copy, change only `noLintDisable: true`
   to `noLintDisable: false` in `project.ts`.
2. Rerun `node --test tools/architecture/adoption.test.ts`. The lint case
   should say `Expected a new [lint_disable]` and `Added none`. The cycle
   repair should still pass. A type error or stale baseline proves nothing here.
3. Restore the setting. Rerun the same tests and confirm they pass.

Repeat for each configurable protection. For an import rule, remove its
registration or narrow its scope and check the affected caller in
[each app](DECISIONS.md#test-every-browser-app). If the tests stay green,
check the file, the registered policy and the expected diagnostic.
For a built-in invariant, exercise the forbidden change directly.

Keep the experiment local. Never run `--baseline init` or `--baseline prune`
with a protection switched off. Pruning can erase the evidence that a
rule stopped running.

#### How the cases work

Each suite scans the checkout once, then once per case. Each edit starts
from the original source. Only the compiler sees the new text. The helper
never writes project files or reads a saved baseline. It uses the real
inventory, tsconfigs and installed dependencies. Custom code reading files
directly still sees the original checkout. Pass `root` beside `name` to
run from another directory.

- **`repair`** requires the named occurrence to disappear with zero new
  violations. The original source must bring back that exact occurrence
  against the reduced baseline in memory. For an import, `resolvesTo`
  checks the replacement target and phase.
- **`reject`** requires a new occurrence in the edited file. For a named
  import rule, include the rule ID, target and phase. A different rule or
  a nested boundary error cannot satisfy the expectation.
- **`allow`** requires one new local import to resolve to the expected
  target and phase with no change in debt. An alias that silently becomes
  an external package fails this test.

Use `append` for a new line or `replace: [before, after]` for a literal
match that occurs exactly once. Give a case a `name` when useful. Pick
one existing implementation file per case and change one import at a time.
The inventory, layout and manual reviews must stay stable. A review can
move to another line. Syntax errors fail the test. Run the host typecheck,
build and tests separately.

Use these cases for resolved local imports, cycles and source checks.
To exercise an `undeclared` import (even with a target), a missing module,
a new file, a changed manifest or several edits together, use
[testProject](AUTHORING.md#test-ownership-first) or
[compare two fixtures](examples/adoption.test.ts).

### Keep the host checks working

Run the application's format and typecheck commands before and after the
copy. `--isolate-deps` isolates dependencies. A root formatter can still
parse the copied files. If its parser cannot handle modern TypeScript such
as `using`, limit its exclusions to the copied implementation and generated
baseline. For example, append the following to the root `.prettierignore`.

```gitignore
/tools/architecture/adoption/
/tools/architecture/definitions/
/tools/architecture/engine/
/tools/architecture/examples/
/tools/architecture/verification/
/tools/architecture/check.ts
/tools/architecture/README.md
/tools/architecture/ADOPTION.md
/tools/architecture/DECISIONS.md
/tools/architecture/AUTHORING.md
/tools/architecture/SELECTORS.md
/tools/architecture/VERIFICATION.md
/tools/architecture/tsconfig.json
/tools/architecture/package.json
/tools/architecture/package-lock.json
/architecture.baseline.json
```

Keep `project.ts`, your rules and their tests under the host's formatter.
Check those files using the tool's TypeScript version. Run the tests on
the copied files with the same Node version as CI.

If your own test needs `createFixture` and the formatter cannot parse
`using`, register `t.after(() => app[Symbol.dispose]())` immediately
after creating the fixture inside a Node test.

## 2. Record the starting point once

Before `--baseline init`, confirm that [a real repair passes and removing a rule breaks its test](#test-adoption-on-the-real-checkout).
Restore the reviewed policy. Use your full policy test command if you have
more test files. Keep those tests in CI alongside the checker.

```sh
node tools/architecture/check.ts --discover --details &&
  node --test tools/architecture/adoption.test.ts &&
  node tools/architecture/check.ts --baseline init &&
  node tools/architecture/check.ts --ratchet
```

Only `--baseline init` creates `architecture.baseline.json` at the scanned
root. It refuses to overwrite a file. Review and commit the reference with
your policy. Do this once, separately from any feature work. Never generate
a fresh reference automatically in CI.

`--ratchet` reports new violations with their current locations. Use
`--ratchet --details` to include the known ones. The plain checker always
shows the strict result, even if a baseline exists.

## 3. Fix a problem and retire its entry

Once the real fix lands, the temporary `repair` test fails because the
original text is gone. Replace it in the same change with a
[permanent fixture](AUTHORING.md) or reverse the edit and reject the
old import. For the catalog example, replace the first case with this one.

```ts
{
  file,
  replace: ['from "./format.js"', 'from "./index.js"'],
  expect: { reject: { code: "file_cycle", target: "src/catalog/index.ts", phase: "runtime" } },
},
```

Run the policy tests again. Once they pass, retire the resolved occurrences.

```sh
node --test tools/architecture/adoption.test.ts &&
  node tools/architecture/check.ts --baseline prune &&
  node tools/architecture/check.ts --ratchet
```

Review the diff to `architecture.baseline.json`. Pruning only removes
entries. If the same change introduces a violation, fix it first. Moving a
file or changing a rule identifier can change its identity. Review such
migrations separately. Once the list is empty, switch CI to the strict
command and remove the reference.

## 4. Protect the reference in CI

Install the application's dependencies and, for an isolated copy, the
checker's dependencies before running tests or comparing the baseline.
If unchanged imports appear as both new and resolved, compare
`--trace-imports` locally and in CI. Restore missing workspace links before
pruning. Never recreate the baseline to compensate for a partial install.

After the first reviewed baseline has landed, fetch the trusted target
commit into the CI checkout. Provide its **full commit SHA** as `BASE_SHA`
from the CI event. Run at the same project root as the local check.

```sh
node tools/architecture/check.ts --ratchet --base "${BASE_SHA:?Set the target commit SHA}"
```

This also rejects an addition to the submitted baseline, even if the change
restores an old file that matches the current code. Setting `BASE_SHA` alone
has no effect. Pass it to `--base` explicitly, including in npm scripts.
A local `--ratchet` without `--base` trusts the working copy. A missing
commit, absent reference or unreadable file fails the protected check.
Never fall back to an unprotected check when the base is unavailable.
Use a reviewed setup change for the initial reference.

Review changes to the checker, project policy, inventory, package manifests,
dependency locks and CI command. A comparison cannot certify that those inputs
were kept equally strict. Run the application build, typecheck and runtime
tests separately. The scanner reads source files. The policy and checker
are executable code, so use a trusted environment to run them.

## What changes the result?

| Edit                                                | Expected result                                                                               |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Insert a blank line above an existing import        | Known. The current line is used only for display.                                             |
| Repeat an existing violation                        | One new occurrence.                                                                           |
| Replace one forbidden target with another           | A regression, even at the same total count.                                                   |
| Add a valid member to an existing package import    | The package boundary stays the same. A rule restricted to specific members still checks them. |
| Remove one forbidden binding from a statement       | Retire just that import or re-export. Reintroducing it later fails.                           |
| Change the source behind a locally re-exported name | A new occurrence, even if the public name stays the same.                                     |
| Repair one edge of a large cycle                    | Retire the imports that are no longer cyclic, even if the displayed path changes.             |
| Add a cycle inside an existing one                  | New cyclic imports fail, even if the displayed path stays the same.                           |
| Restore a previously fixed violation                | It fails against the pruned reference.                                                        |
| Break the project configuration                     | The scan fails and leaves the reference untouched.                                            |

A strict cycle diagnostic shows one path. The reference counts every
participating import, including parallel imports, type edges and projected
dependencies between owners. The same import can participate at both levels.
A restriction on named members and a public re-export can also produce
several occurrences at one location. The checker records each forbidden
binding separately. This explains why the number of occurrences can
exceed the strict count.

The reference keeps stable facts such as rule id, file, target, original
specifier and phase where available. It counts duplicates. Syntax checks
use a digest of their subject, so editing a reported expression can require
review. It omits line numbers, diagnostic wording and source snippets.
Paths and import specifiers are still visible. Review the file before sharing.

One narrow normalization handles a literal relative JS import under ignored
build output in its own workspace. When the exact file appears after a build,
`unresolved_import` can become `outside_project`. These use one
`generated_import` identity for comparison. The strict report keeps the
original code and the dependency is still a finding.

## Automation

These modes require a whole-project scan. A path argument is an error.
`--root` changes both the source root and the baseline location.

| Exit | Meaning                                                                                                  |
| ---- | -------------------------------------------------------------------------------------------------------- |
| `0`  | Discovery completed, the reference was created or pruned, or the comparison is clean.                    |
| `1`  | New debt, an unauthorized allowance or a stale reference. Run `--baseline prune` only for resolved debt. |
| `2`  | Invalid arguments, unreadable input or incomplete scan. Check stderr.                                    |

`--json` keeps the strict `issues`, optional `reviews` and graph totals.
Reviews are advisory and never become allowances. The `adoption` field
adds `mode` and `counts`. Discovery adds `areas`, `priorities`, `coding` and
`decisions`. Each decision has a `topic`, a `question`, a suggested `check`
and an example or count. The same data is available in `project.discover().decisions`.
Use `topic` to narrow each [decision](adoption/contract.ts) in TypeScript.

| Topic        | What the scanner observed                                                                                                                      |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `ownership`  | A `source` with its assigned role and owner. For a private import, `consumer` and `remedy` describe the conflict.                              |
| `resolution` | A named `dependency` with its phase, local target and resolution through source or a package export.                                           |
| `runtime`    | The first `client`, `server` and `owner`, plus all matching `groups` with `workspace`, `owner`, `clients` and `servers`.                       |
| `lint`       | `directives` counts matching comments. `unchecked` counts those outside `noLintDisable` and `firstUnchecked` gives the first location, if any. |

A missing topic says nothing about whether a rule runs. Only `coding`
counts files checked. Questions never enter the baseline.
A comparison includes `known`, `added`, `retired` and `unapproved`.
After pruning, `adoption.status` describes the outcome and
`adoption.comparison` describes the diff from before the write.

For a custom workflow, call `project.discover({ root })` and use
[the comparison API](adoption/compare.public.ts). The
[runnable example](examples/adoption.test.ts) compares two scans in memory.
No API in that example writes a baseline.
