# Select files and imports

Start with [one local rule](AUTHORING.md). Use a string for an exact module name or source path. Add [`files` and `imports`](definitions/selectors.public.ts) when a decision depends on more than one file, a family of packages or an owner. The [import group example](examples/imports.test.ts) runs with `node --test tools/architecture/examples/imports.test.ts`.

## Read an import restriction

```ts
import { defineRules } from "../definitions/rules.public.ts";
import { files, imports } from "../definitions/selectors.public.ts";

export const orders = defineRules("forbid-import", {
  "orders/no-other-storage": {
    from: files({ under: "src/orders" }),
    target: imports({
      owner: "different",
      to: files({ segment: "storage" }),
      except: [{ to: "src/catalog/storage/read.public.ts", phase: "type" }],
    }),
    message: "Ask the catalog for a public operation.",
  },
});
```

An order file cannot use storage owned by another feature. A type-only dependency on one exact public file is exempt. Other checks and later rules still apply. The first matching import rule supplies the advice. A built-in violation on the same dependency stays in `boundary`.

- **All fields** in one object must match.
- **`anyOf`** adds a requirement that at least one alternative match.
- **`except`** excludes an edge if any exception matches. With only `except`, the rule matches everything outside those exceptions.
- Each item of `anyOf` or `except` is a flat condition or a compiled selector such as `moduleRef(...)` or `imports(...)`. Name a complex exception once and reuse it.

## Choose a source

`files(...)` returns a selector for a source. The outer rule's `from` uses it directly. Inside `imports`, both `from` and `to` accept it or a single exact file path. `to` requires an indexed destination.

| File field    | Meaning                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `under`       | Descendants of a directory or any of several directories. `"src/cart"` excludes `"src/cart-old"`.                  |
| `only`        | A list of exact source filenames. Build a reusable list with `pathsUnder("src/cart", ["store.ts", "io/read.ts"])`. |
| `role`        | `"entry"`, `"internal"`, `"support"` or `"test"`, as classified by the project.                                    |
| `composition` | The exact startup directory assigned by the project.                                                               |
| `basename`    | One exact final filename or a list of names. `entry.ts` excludes `legacy-entry.ts`.                                |
| `endsWith`    | One literal filename suffix or any of several, such as `[".client.ts", ".client.tsx"]`.                            |
| `segment`     | One complete path component.                                                                                       |
| `except`      | A list of exact paths, `{ under }`, `{ basename }`, `{ endsWith }` or another file selector.                       |

Directories and source paths are project-relative and use forward slashes. Write file extensions explicitly. A directory can contain literal route brackets. The checker rejects empty lists, absolute paths and wildcards. `anyFile` is an explicit unrestricted file selector for a wiring endpoint. Keep grants as narrow as possible.

The [runtime example](examples/runtime.ts) uses suffixes on both ends of a
resolved import. Verify aliases with `node tools/architecture/check.ts --trace-imports path/to/source.ts`.
A target matched with `to` must resolve to an indexed file. A missing
mapping can leave an apparent local alias external. Check the target in a
[layout test](examples/runtime.test.ts) before relying on the rule.

## Choose which import fact matters

| Condition inside `imports`                    | Matches                                                                                                                                                          |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `specifier: "@shop/data"`                     | Only that spelling, including when resolution failed.                                                                                                            |
| `specifierUnder: "@shop/data"`                | Subpaths such as `@shop/data/sql`. The package root is excluded.                                                                                                 |
| `packages: ["@shop/data", "driver"]`          | A listed name or its slash-delimited subpaths. `driver-old` stays separate. A scope like `@shop` covers the whole scope.                                         |
| `builtin: true`                               | A builtin recognized by the running Node version, including `node:fs` and `fs`.                                                                                  |
| `relativeUnder: "local"`                      | A dot-prefixed import whose path, joined to the importer's folder, equals or falls under `local`. Works for missing sources and assets.                          |
| `targetPath: { under: ["src/db", "src/io"] }` | Resolved path when available, otherwise the written specifier. Also accepts `only` for an exact file list or `contains` for a literal substring.                 |
| `hasTarget: false`                            | The resolver supplied no path. This includes external packages and assets.                                                                                       |
| `resolution: "missing"`                       | The resolver classified the dependency as missing. Other values are `source`, `package_export`, `external`, `outside`, `undeclared` and `asset`.                 |
| `owner: "same"`                               | Both files share an identified owner. Two unowned files do not qualify.                                                                                          |
| `owner: "different"`                          | An indexed destination has a different owner. This includes a change between an owner and no owner.                                                              |
| `namedWorkspaces: "different"`                | Both files belong to named workspace packages with different ids. `"same"` requires the same named package. A root or container never counts as a named package. |
| `phase: "type"`                               | The entire dependency is erased. `"runtime"` includes mixed imports that load a module.                                                                          |

For a specific imported member, put `members` and `phase` **on the rule**. In `import { type Price, load } from "prices"` the dependency is runtime, but `Price` is type-only. A restriction on runtime uses of `Price` must permit this example.

A failed alias can still match `moduleRef("src/cart/read.public.ts", "@shop/cart/read")` via its public name. An omitted file can have a resolved path and no indexed source. To test package access, include cases with a missing target, an unexported subpath and a similar-looking package name.

## Use the complete inventory

Use `inventory: { source: "git" }` for tracked files and new files visible to Git. The checker excludes its own directory. Add `exclude: ["generated"]` to skip another project-relative directory. A separate checkout passed with `--root` can have its own tool directory. Exclude that directory explicitly if needed.

[`layout.ownership`](README.md#choose-a-layout) and `rules` share the complete inventory, with or without Git. Use `inLayer` for a technical layer at any depth. It uses the same winning ownership rule as the scanner. Unknown layer names fail configuration. `markedOwners` checks for a marker directly under an owner. Its `files` selector matches the files belonging to that owner. Its `marker` selector matches only the marker file.

The following `project.ts` illustrates two rules. Keep any existing coding options and startup permissions when adding them to a project.

```ts
import { defineProject } from "./definitions/project.public.ts";
import { defineRules } from "./definitions/rules.public.ts";
import { imports } from "./definitions/selectors.public.ts";

export default defineProject({
  inventory: { source: "git" },
  layout: {
    rootWorkspace: "package",
    production: "all",
    publicEntries: "standard",
    ownership: [{ under: "api", by: "layer", layers: ["domain", "store"] }],
    composition: [],
  },
  rules: ({ inLayer, markedOwners }) => {
    const jobs = markedOwners({ under: "api", marker: "job.public.ts" });
    const policy = defineRules("forbid-import", {
      "domain/no-storage": {
        from: inLayer("domain"),
        target: imports({ anyOf: [{ to: inLayer("store") }, { packages: ["driver"] }] }),
        message: "Pass a repository into the domain.",
      },
      "jobs/no-clock": {
        from: jobs.files,
        target: "node:timers",
        message: "Pass a clock into the job.",
      },
    });

    return [policy];
  },
});
```

Use [`testLayout` and `testProject`](examples/layout.test.ts) with the actual project. The helpers detect this Git inventory. Include the owner's marker and layer files even in a scoped case. Scoping selects findings after ownership has been established.

If another system supplies the full source list, return `files` and `layout` from the [project factory](definitions/project.public.ts). Choose either `files` or a Git inventory. The same canonical paths feed ownership, markers and dependency checks.

For string predicates such as `coding.reviewInterface` or global `names`, `matches(/Endpoints$/)` returns a repeatable check. Stateful expressions with `g` or `y` are rejected. Use synchronous functions for custom messages. Keep app-specific paths and decisions beside the rules.

## Match a global name

`forbid-global` strips the host prefix from statically named accesses through
`window`, `globalThis`, `global` and `self`. Select the property you need to
protect. Selecting `"window"` also reports ordinary uses of the browser host.

| What the rule protects      | `names`                                  | Example it catches                    |
| --------------------------- | ---------------------------------------- | ------------------------------------- |
| One global                  | `["fetch"]`                              | `window.fetch(url)`                   |
| One method                  | `["navigator.sendBeacon"]`               | `navigator.sendBeacon(url)`           |
| A family of top-level names | `matches(/^kiosk(?:Printer\|Scanner)$/)` | `const { kioskScanner } = globalThis` |

A predicate receives top-level names. Use a list for exact dotted paths.
The [device rule](examples/features.ts) and its [tests](examples/features.test.ts)
distinguish a global device from a field on an injected object.
