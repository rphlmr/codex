---
paths:
  - "**/*.{ts,tsx,mts,cts}"
---

# Architecture

Follow the project's structure and boundary rules, including
`tools/architecture/project.ts` when present. Use these defaults for new code.

- Group code by feature. Ask which files would disappear if the feature went
  away. Keep a small operation in one file until it needs private helpers.
  When splitting it, put types, schemas, and inputs in `contract.ts`, public
  operations in `*.public.ts`, and private I/O in `service.ts`.
- Move behavior to the nearest common owner when independent consumers need
  it to evolve together. Similar code alone is weak evidence for sharing.
- Use another feature's public entries for all imports, including type
  imports and imports through path aliases.
- In public entries, export declarations where you define them. Don't use
  export lists, re-exports, or aliases for imported values such as
  `export const search = internalSearch`. Give public functions their own
  signatures and pass arguments explicitly to private helpers.
- Across workspaces, use declared package exports. Don't widen a package's
  API just to silence an import error.
- Pass a service everything it uses (API client, URLs) through its factory's
  dependencies object. Don't import singletons or read global configuration
  inside a service.
- Wire dependencies once at the app entry or a provider and inject services
  into the code that uses them. Limit each wiring exception to one startup
  file and one private service.
- Point dependencies one way: entry and orchestration, then features, then
  API clients and utilities. When a lower layer needs a type from a higher
  one, move the type down.
- Keep the pure core (evaluation, rules, schemas) free of framework and I/O
  imports. Reach the host through a ports type of injected functions, such as
  `getLanguage`.
- Accept an `AbortSignal` in service functions that do I/O, and pass it on.
- Keep test helpers, fakes, and fixture data in a `test/` folder at the
  package root that mirrors the `src` path, never in `src/`, where they read
  like package API. Test files stay next to the code they test, and build
  configs leave `test/` out of the output.
