# Working on the architecture checker

Use Node.js 24.24+ and run these commands from this directory.

```sh
npm ci --ignore-scripts
npm ci --prefix quality --ignore-scripts
npm --prefix quality run format:check
npm --prefix quality run lint
npm run verify
```

CI runs the same commands on Node.js 24 and 26. Oxfmt checks formatting and
type-aware Oxlint fails on any warning. The separate `quality` lockfile keeps
these tools out of both installation modes. Use `npm --prefix quality run format`
to apply formatting locally.

`npm run verify` typechecks the development tree and the copy separately.
`npm test` covers the public API, examples, engine and CLI. `npm run test:copy` creates a
temporary ESM project outside the checkout, installs development tools
using the pinned lockfile and runs [the real copy command](copy.ts).
The [storefront](test/consumer/src) exercises a type-only violation,
its repair, a scoped rule, JSON output and type errors in a local policy.
The tests also protect pre-existing files, local edits, TypeScript completion and literal rule ids.

When adding a [selector](src/SELECTORS.md), compare the original predicate
and its declarative form on positive and negative cases. Test a missing
target, a target outside the inventory, a lookalike path and a mixed
type/runtime import. See [import conditions](src/definitions/import-filter.test.ts)
and [owner markers](src/definitions/ownership.public.test.ts).

To run a focused test, use `node --test src/engine/ownership/contract.test.ts`.
Run `node src/check.ts --root src` to check the checker itself. The
[CLI test](src/check.test.ts) requires no violations or reviews from its
own copied sources. [Core dependency tests](src/engine/inspect.public.test.ts)
protect the pure analysis code independently of application policy.

## Check both adoption paths

The [decisions guide](src/DECISIONS.md) starts with tests against the actual
project policy. Keep discovery examples advisory. Two policies can produce
the same initial report and disagree on the next change. Test both outcomes
in a [real copy](copy.test.ts) and check that [baseline commands](src/definitions/inspection.test.ts)
skip evidence needed only for the questions.

A [fresh storefront](copy.test.ts) must work in strict mode with no baseline.
The [existing-project guide](src/ADOPTION.md) exercises the same scan with
an optional comparison. Keep the strict JSON shape, messages, reviews,
scoping and exit codes stable. `--discover` and `--ratchet` never write.
Only an explicit initialization or a successful prune can change a reference.

Keep [checkout tests](src/definitions/adoption.test.ts) separate from the
strict scan. A single edited source is visible only to the TypeScript reader
for that case. The real project supplies inventory, resolution and policy.
Check the new or retired occurrence and verify its phase and target.
Keep the [multi-app example](src/DECISIONS.md#test-every-browser-app)
independent of the rule under test.

Keep baseline I/O and Git access in [the baseline service](src/adoption/service.ts).
Collect optional evidence during the same compiler pass. Compare stable
occurrences independently of display order, wording, locations and cycle
witnesses. The [graph tests](src/engine/cycles/components.test.ts) compare
cyclic edges with transitive closure. The [comparison tests](src/adoption/compare.public.test.ts)
and [CLI tests](src/adoption/cli.public.test.ts) exercise duplicates, equal
totals, protected Git references and invalid input. If identity changes,
review the baseline version and provide a migration path.

## Where a decision belongs

The authoring API owns [layout choices](src/definitions/layout.ts). A complete
layout derives both the feature and startup roots. An explicit extension
adds to starter defaults. Keep the native presets independent of these two
choices. The project reader supplies canonical paths once, before applying
the reporting scope. Test changes with [layout cases](src/definitions/layout.test.ts),
the [copyable example](src/examples/layout.test.ts) and editor completions in
[the copied project](copy.test.ts).

Keep the graph independent of [module conventions](src/README.md#conventions-and-invariants).
The compiler adapter records [which bindings are direct](src/engine/project/exports.ts)
and [which calls are computed](src/engine/project/imports.ts).
[Module checks](src/engine/ownership/check.public.ts) decide how to report
those facts. Never filter completed reports or remove import edges to
implement a permission. [Compare graphs, scoped reports and cycles](src/definitions/conventions.test.ts)
under both policies. A new review must remain visible in the CLI and
have a negative example that still blocks the check.

| Decision                                        | Implementation                                                                                                                                                  | Regression tests                                                                                                                                                                |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How do users define a project and name rules?   | [Project](src/definitions/project.public.ts), [kinds](src/definitions/rules.public.ts) and [compiler](src/definitions/compile.ts)                               | [Rule precedence](src/definitions/project.public.test.ts) and [invalid policies](src/definitions/validation.test.ts)                                                            |
| Which local conventions are reusable?           | [Ownership](src/definitions/ownership.public.ts), [selectors](src/definitions/selectors.public.ts) and [wiring](src/definitions/wiring.public.ts)               | [Layouts](src/definitions/ownership.public.test.ts), [paths](src/definitions/selectors.public.test.ts) and [grants](src/definitions/wiring.public.test.ts)                      |
| How do rule authors test real projects?         | [Test helpers](src/definitions/testing.public.ts) and [authoring guide](src/AUTHORING.md)                                                                       | [Incorrect fixtures](src/definitions/testing.public.test.ts) and [examples](src/examples)                                                                                       |
| How is an inventory shared by owners and rules? | [Git discovery](src/definitions/git.public.ts) and [project](src/definitions/project.public.ts)                                                                 | [Inventory, scope, group defaults and optional registries](src/definitions/project-inventory.test.ts)                                                                           |
| What does another project see?                  | [Module definition](src/definitions/portable.public.ts), [emitted declarations](src/engine/project/declarations.public.ts) and [verification](src/verification) | [Declaration reachability](src/verification/declarations.public.test.ts), [consumer](src/verification/consumer.public.test.ts) and [lint](src/verification/lint.public.test.ts) |
| How are findings displayed?                     | [Messages](src/definitions/messages.public.ts) and [CLI](src/definitions/cli.public.ts)                                                                         | [Detached facts and fallback](src/definitions/messages.public.test.ts) and [guide snippets](copy.test.ts)                                                                       |
| How are presets and file overrides combined?    | [Config](src/engine/config/contract.ts), [validation](src/engine/config/schema.ts) and [resolution](src/engine/config/resolve.public.ts)                        | [Precedence, validation and scope](src/engine/config/resolve.public.test.ts)                                                                                                    |
| Which files belong to a feature?                | [Ownership](src/engine/ownership/contract.ts)                                                                                                                   | [Parents, children and siblings](src/engine/ownership/contract.test.ts)                                                                                                         |
| Who may import a file?                          | [Import and entry rules](src/engine/ownership/check.public.ts)                                                                                                  | [Allowed and denied imports](src/engine/ownership/check.public.test.ts)                                                                                                         |
| Which files exist?                              | [Project service](src/engine/project/service.ts)                                                                                                                | [Workspaces and generated files](src/engine/project/service.test.ts)                                                                                                            |
| What does an import load?                       | [Compiler adapter](src/engine/project/compiler.ts) and [resolution](src/engine/project/resolution.ts)                                                           | [Syntax and aliases](src/engine/project/scan.test.ts) and [package conditions](src/engine/project/resolution.test.ts)                                                           |
| Where did a symbol originate?                   | [Bindings](src/engine/project/origins.ts) and [forwarding](src/engine/cycles/forwarding.ts)                                                                     | [Relays and aliases](src/engine/cycles/contract.test.ts)                                                                                                                        |
| Which dependencies form a cycle?                | [Cycle checks](src/engine/cycles/check.public.ts) and [components](src/engine/cycles/components.ts)                                                             | [Exhaustive three-vertex graphs](src/engine/cycles/components.test.ts)                                                                                                          |
| Which checks apply to a selected path?          | [Analysis](src/engine/analyze.ts)                                                                                                                               | [Scope](src/engine/ownership/contract.test.ts) and [command line](src/check.test.ts)                                                                                            |
| Which facts does an optional rule need?         | [Syntax](src/engine/project/syntax.ts), [globals](src/engine/project/globals.ts) and [signatures](src/engine/project/signatures.ts)                             | [Bindings, comments and callbacks](src/engine/project/syntax.test.ts)                                                                                                           |
| Which restrictions apply to a project?          | [Options](src/engine/rules/contract.ts) and [checks](src/engine/rules/check.public.ts)                                                                          | [Imports, entries and registration](src/engine/rules/check.public.test.ts)                                                                                                      |
| What does the application own?                  | [Project policy](src/project.ts), [command](src/check.ts) and [copy helper](copy.ts)                                                                            | [Local CLI](src/check.test.ts) and [source copy](copy.test.ts)                                                                                                                  |

Keep the core independent of the filesystem, compiler and application.
Add facts to the [model](src/engine/model/contract.ts) when checks need
to share them. Keep compiler objects inside `src/engine/project/`.
Wire filesystem access at the [project entry](src/engine/project/scan.public.ts).
The running checker supplies its canonical directory to discovery.
A similarly named directory in another project remains part of that
project. Explicit inventories remain authoritative.

Keep the optional [verification helpers](src/VERIFICATION.md) out of the scan path. Check assumptions with both passing and failing examples. A new copy must run the standard scan without a linter, a loader or a Git repository.

Each scan owns its caches and passes the cancellation signal to the project
service. Optional syntax facts use the existing traversal for selected
files. Keep the [public options](src/engine/project/contract.ts) independent
of Node and compiler types.

## Add a local rule

Start with the [authoring guide](src/AUTHORING.md). Use `defineRules`
for an application decision and `testRule` with the registered project
to protect its behavior and priority. Use `testProject` when several
rules interact. Keep application paths, names and permissions in the
local project. A new combination of selectors needs no engine change.

## Extend the checker

1. Reproduce the unwanted import and its closest valid use with the
   [project fixture](test/project/fixture.ts).
2. Keep a single implementation of each check. Compile named rules to
   native checks and validate their fields at the same boundary. Preserve
   the original issue code and any nested boundary when adding a rule id.
3. Exercise both cases through the public API. For graph rules, also scope
   the scan to a target or relay and assert the resulting route.
4. Keep tests beside the code they exercise. Shared builders live under
   `test/`. Only the tests under `src/examples/` travel with the copy.
5. Update [the starter](src/project.ts) and the guide when a public
   convention changes. Recheck the CLI and the copied project.
