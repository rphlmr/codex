---
paths:
  - "**/*.{ts,tsx,mts,cts}"
---

# Architecture

Follow the project's structure and boundary rules, including
`bretelles.config.ts` when present. With Bretelles 0.3+, use
`bretelles presets headlessFeatures` for the public entry and signature
policy and `bretelles presets extend` for project-specific additions.

- Group code by feature. Ask which files would disappear if the feature went
  away. Keep a small operation in one file until it needs private helpers.
  When splitting it, keep private I/O and schemas with the feature.
  Give each public operation its own contract and implementation.
- Move behavior to the nearest common owner when independent consumers need
  it to evolve together. Similar code alone is weak evidence for sharing.
- Preserve supported callers. Before exposing a new capability or widening
  a package export, check that the caller needs it. Verify the public
  path and the closest forbidden import with the project's own check.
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
- Use XState v5 for coordinated workflows. Keep the machine private to
  the feature. Callers send intents and observe results. Leave ordinary
  framework-managed requests with the framework.
- Keep test helpers, fakes, and fixture data in a `test/` folder at the
  package root that mirrors the `src` path, never in `src/`, where they read
  like package API. Test files stay next to the code they test, and build
  configs leave `test/` out of the output.
