# Decide what a change may do

Pick one change you want to allow and its closest forbidden neighbor.
For example, the cart may import the catalog contract. May it also import
the catalog's database client? The starter already rejects the second import.

- **In an empty repo**, try the [first test](README.md#try-a-decision-before-writing-app-code)
  after [installation](README.md). Run `node --test tools/architecture/project.test.ts`
  without application code, Git or a baseline.
- **With source files**, run `node tools/architecture/check.ts --discover`
  from the project root. Compare the inventory with the code you ship.
  Look at the decisions before triaging repeated problems.

Keep each choice in [project.ts](project.ts) or a group it imports. Tests
should import that same project. A clean scan only describes today's code.
A rule that prevents tomorrow's first bad import can have zero findings.

## Check the assumptions behind the graph

When adopting an existing workspace, [keep its package API intact](ADOPTION.md#keep-workspace-apis-intact).
Test a known import, a second occurrence and a private subpath before changing `exports`.

| Question                            | Try both sides                                                                                                  | How to check                                                                                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What ships?                         | Keep an app and its workspace dependency in the inventory. A tool may read a fixture. Production code may not.  | Check file and workspace counts, then `--explain` and [layout tests](examples/layout.test.ts).                                                                    |
| Who owns this file?                 | A sibling imports the public entry, then tries a private implementation. Include a shared file if you have one. | Pin `owner`, `role` and `workspace` with [testLayout](AUTHORING.md#test-ownership-first).                                                                         |
| Where does an import go?            | Resolve a local alias and a package export. Try a deep path that bypasses the export.                           | Check `--trace-imports` on the consumer. Assert the phase, resolution and target in `testLayout`. A bare alias reported as `external` can hide a missing mapping. |
| Who creates services?               | Approve a specific startup import. Try the same import from its neighbor.                                       | Check [composition and allowWiring](examples/wiring.test.ts) with `testProject`.                                                                                  |
| Which way can dependencies flow?    | Let storage implement a port. Try importing storage from business logic.                                        | Adapt a [layer rule](examples/layout.ts). Test an allowed caller as well as a forbidden one.                                                                      |
| Can a public module forward a name? | If needed, allow one unchanged export and try a rename. Review any computed load separately.                    | Check [module conventions](examples/conventions.test.ts). Import boundaries still apply.                                                                          |

## Can two files with the same owner run in different environments?

Suppose a browser entry can import a server type but must never load the
server module at runtime. Both files can be private to the same feature.
Discovery groups `.client.*` and `.server.*` files by workspace and owner.
The text view shows up to six matching groups and two files per side.
Use `--discover --json` for the full list. These names do not prove an
import exists or that a rule protects it. Include your actual browser
entry points even if the scanner finds no pairs.

1. Copy [runtime.ts](examples/runtime.ts) and [runtime.test.ts](examples/runtime.test.ts)
   into `rules/`. Adapt the file suffixes and the fixture's paths to your repo.
2. In `rules/runtime.test.ts` replace the `defineProject` import with
   `import project from "../project.ts";` and remove the local `const project`.
   Keep `project` in `testRule`. Run `node --test tools/architecture/rules/runtime.test.ts`.
3. If this restriction belongs here, import `runtime` from `./rules/runtime.ts`
   in `project.ts` and add it to `rules`. Keep the existing rules and coding checks.
   Re-run the test. Check a relative import, an alias, `import type` and a shared
   module. Removing the registration or breaking the fixture's alias must fail the test.

### Test every browser app

The fixture supplies its own `tsconfig.json`. A real app could lose its
alias while that fixture stays green. Use [testAdoption](ADOPTION.md#test-adoption-on-the-real-checkout)
to exercise the installed project and the same rule as CI.

List browser apps independently of the rule. Use the deployment registry
or workspace manifests. In this example every directory under `apps/`
ships a browser entry, each app maps `~/*` to its own `src/*`, and all
apps use the rule above. Save as `tools/architecture/browser.test.ts`.

```ts
import { readdirSync } from "node:fs";

import { testAdoption } from "./definitions/testing.public.ts";
import project from "./project.ts";

const apps = readdirSync("apps", { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

testAdoption(project, {
  name: "Browser entries in every app",
  cases: apps.flatMap((app) => {
    const src = `apps/${app}/src`;
    const file = `${src}/entry.client.tsx`;
    const target = `${src}/load.server.ts`;
    const reject = {
      code: "restricted_import",
      ruleId: "browser/no-server",
      target,
      phase: "runtime",
    } as const;

    return [
      { name: "alias", file, append: 'import "~/load.server";', expect: { reject } },
      { name: "relative", file, append: 'import "./load.server.js";', expect: { reject } },
      {
        file,
        append: 'import type { Order } from "~/load.server";',
        expect: { allow: { target, phase: "type" } },
      },
      {
        file,
        append: 'import "~/shared";',
        expect: { allow: { target: `${src}/shared.ts`, phase: "runtime" } },
      },
    ] as const;
  }),
});
```

Run `node --test tools/architecture/browser.test.ts` from the application
root. An empty list or a missing entry fails. Try narrowing the rule to
one app and check that another app's tests fail. Restore the rule.
The example checks **direct** imports to resolved sources. An unmarked
intermediary or a computed target needs separate verification.

## Who enforces source checks?

The starter sets `coding: { noLintDisable: true, maxParameters: 2 }`.
Replacing `project.ts` without `coding` removes both checks. In discovery,
`0/40` means a check ran on zero files. It may be disabled or have an empty
scope. Discovery counts comments matching the checker's `noLintDisable`
pattern. Your linter may interpret them differently. Matches outside the
check's scope contribute no debt to this checker.
Test a [new suppression in a clean file](ADOPTION.md#test-adoption-on-the-real-checkout).
If suppressions exist, also try a duplicate and a replacement at a constant count.
If a separate linter owns the rule, verify that it reports the suppression
itself. An unrelated error or a rule that the comment successfully disables
cannot prove this policy. Also test a third parameter against the
[coding rules](README.md#coding-rules).

## Choose the CI check

With source files in place, run `node tools/architecture/check.ts`.
Keep that strict command in CI if it passes. For existing debt, use
[testAdoption](ADOPTION.md#test-adoption-on-the-real-checkout) before
recording a baseline.

1. Try a real fix for a recurring finding. For a cycle through a package's
   own barrel, test the direct import and check that no new boundary fails.
2. [Temporarily disable one configurable rule](ADOPTION.md#check-that-the-test-can-fail).
   Verify that its test fails. Restore the rule and confirm the test passes
   again. Repeat for the other protections you rely on.
