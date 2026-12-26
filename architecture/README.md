# Architecture checks

Copy a working TypeScript checker into a JavaScript or TypeScript project.
Your repo owns the rules, the command and the engine. A cart may use a
catalog's public contract. Importing its private database client fails the
check, even through an alias or a type-only import.

Start with [the decisions guide](src/DECISIONS.md). Try one change you want
to allow and its closest forbidden neighbor. Use `--discover` to find examples
in your own project, including choices that a clean scan cannot verify.
Before saving a baseline, [try a real repair and prove your tests catch a missing rule](src/ADOPTION.md#test-adoption-on-the-real-checkout).
For browser boundaries, [check every app](src/DECISIONS.md#test-every-browser-app).

## Add it to a project

Use Node.js 24.24+ for the checker. For a new ESM project, run this from the Codex checkout.

```sh
node architecture/copy.ts /path/to/project
```

The destination must already exist. The script creates `tools/architecture/`
without editing the application manifest, lockfile, TypeScript settings or
Git index. It refuses to overwrite a previous copy. Review and commit the
copied sources with your application.

The checker uses TypeScript's native compiler API and Zod. In a **fresh**
ESM project, install the tested versions from its root.

```sh
npm install --save-dev --save-exact typescript@7.1.2 zod@4.6.7 @types/node@26.6.12
```

An empty repo can run [a policy test](src/README.md#try-a-decision-before-writing-app-code)
immediately after installation. With a first source file such as
`src/catalog/contract.ts`, run `node tools/architecture/check.ts --discover`.
Once the strict command `node tools/architecture/check.ts` passes, keep it in CI alongside your tests.
No Git repository, baseline or additional settings are required.

### Existing project

If you want to keep the application's compiler or module format, use this
copy command **instead of the one above**. It includes a private ESM
manifest, npm lockfile and local ignore file under `tools/architecture/`.
The checker remains editable source. The copy script never runs npm.
Install the project's dependencies as usual so workspace links exist.

```sh
node architecture/copy.ts --isolate-deps /path/to/project
cd /path/to/project
npm ci --prefix tools/architecture --ignore-scripts
node tools/architecture/check.ts --discover
```

Discovery is read-only. Check which features own the files, how many files
each coding check covers and which imports cause repeated findings.
For workspace imports, [keep existing package APIs intact](src/ADOPTION.md#keep-workspace-apis-intact).
Use `node tools/architecture/check.ts --trace-imports path/to/file.ts` to
verify that an alias resolves to the intended file. Edit [project.ts](src/project.ts) to reflect the
architecture you intend to enforce. The [adoption guide](src/ADOPTION.md)
shows how to record existing debt once, block new violations and retire
fixed entries in the same change.

To evaluate the starter without copying, run `npm ci` in this directory,
then `node src/check.ts --root /path/to/project --discover`. This uses
the policy next to this checkout's CLI.

## What you get

| Inside `tools/architecture/`             | Purpose                                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [`project.ts`](src/project.ts)           | Edit the project rules and approve startup imports here.                                             |
| [`definitions/`](src/definitions)        | Define named rules, selectors, ownership, wiring and tests in TypeScript.                            |
| [`DECISIONS.md`](src/DECISIONS.md)       | Choose which changes to allow and test the closest forbidden example.                                |
| [`ADOPTION.md`](src/ADOPTION.md)         | Compare a complete scan with a reviewed baseline and protect it in CI.                               |
| [`AUTHORING.md`](src/AUTHORING.md)       | Follow the same steps to add, register and test each rule.                                           |
| [`SELECTORS.md`](src/SELECTORS.md)       | Match dependencies, layers and owners. Keep exceptions local to one rule.                            |
| [`VERIFICATION.md`](src/VERIFICATION.md) | Test published types, an isolated consumer and an existing Oxlint policy. Customize diagnostic text. |
| [`examples/`](src/examples)              | Copy working definitions and run their tests. They are inactive in the starter.                      |
| [`check.ts`](src/check.ts)               | Run locally or in CI. A failing check includes a file, line, code and repair advice.                 |
| [`engine/`](src/engine)                  | Local TypeScript source for discovery, import resolution and checks.                                 |
| [`tsconfig.json`](src/tsconfig.json)     | Typecheck the tool independently of application code.                                                |
| [`README.md`](src/README.md)             | Keep the [usage guide](src/README.md) with the copy.                                                 |

The starter works without Git. For a different project structure, [choose a layout](src/README.md#choose-a-layout)
and use [`testLayout`](src/examples/layout.test.ts) to check owners, public
entries and shared files before adding custom rules. Both filesystem and
Git discovery use the same [layout](src/examples/layout.ts).

The starter requires public entries to define their own API. A library
can [declare specific re-exports or computed loads](src/README.md#conventions-and-invariants)
in `conventions`. The [example tests](src/examples/conventions.test.ts)
show how a permission leaves private imports blocked and an unknown
runtime target visible for review.

Run `node tools/architecture/check.ts --explain src/catalog` to see which
feature owns each file. The [storefront](test/consumer/src) is a working
example. The cart uses the catalog's type. Only the startup code needs to
create a catalog service. Uncomment that one approval in `project.ts` to
allow the example's import.

## Add a rule without editing the engine

For example, only the storage adapter in orders may import `readFileSync`
from `node:fs` at runtime. Put this in `tools/architecture/rules/orders.ts`.

```ts
import { defineRules } from "../definitions/rules.public.ts";
import { files } from "../definitions/selectors.public.ts";

export const orders = defineRules({
  "orders/no-direct-disk": {
    kind: "forbid-import",
    from: files({ under: "src/orders", except: ["src/orders/storage.ts"] }),
    target: "node:fs",
    members: ["readFileSync"],
    phase: "runtime",
    message: "Read order files through storage.ts.",
  },
});
```

Import `orders` in `project.ts` and put it in `rules: [orders]`.
[Pass the registered project to your test](src/AUTHORING.md#add-a-rule)
so that removing the group breaks the test. The
[example tests](src/examples/orders.test.ts) cover both sides of the
exception. Run `node --test tools/architecture/examples/*.test.ts` to
try the samples. The [authoring guide](src/AUTHORING.md) covers globals,
private entries, runtime registration and tests for a complete project.

## Updating or contributing

Updates are manual. Copy into a fresh temporary directory, compare
`tools/architecture/` with your version and review the changes you want.
Keep local policies and engine edits under version control.

The development scripts, engine tests and fixtures stay outside the copy.
`--isolate-deps` includes only the pinned development dependencies and their
lockfile in the local setup. See the
[contributor guide](CONTRIBUTING.md) to verify a change.
