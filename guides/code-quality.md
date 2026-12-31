# Code quality

## Feature ownership and layout

**Keep code that changes together in the same place.** Within each layer, start with the feature that owns the behavior. If you removed it, which files would disappear with it?

- Start with a file. When a behavior needs several files, group them in a folder named for that behavior. Apply the same rule inside a feature. Let `quality/history-chart.tsx` and `quality/repository-picker.tsx` share a folder instead of repeating `quality-` on each file.
- Keep the contract, implementation, private helpers and tests with their owner. Put each test beside its subject, such as `history-chart.test.tsx` or `service.test.ts`. Avoid catch-all folders like `utils/` and `common/`.
- Move code up to the nearest common owner when independent consumers rely on the same behavior and need it to evolve together. Similar names or implementations alone are weak evidence for sharing.
- Choose which operations other features can import. Give each a named entry that implements the operation or composes its private helpers, such as `@/modules/jobs/history`. Keep helpers private even when a sibling file needs a TypeScript export.

Preserve supported public entries while other consumers depend on them. Keep changes scoped to the requested behavior.

## Naming and signatures

Follow the language and project conventions. Use domain names and explicit
units. Preserve external signatures and derive their types from the provider.
Keep identifiers distinct when swapping them would target the wrong resource.
Where the project has no executable signature policy, use named options
for three or more inputs where supported and for optional TypeScript inputs.

## Testing

Give each behavior one primary test through the smallest reliable public
boundary. Extend existing coverage when it catches the same regression.
Add another layer only for a distinct integration risk. Exercise the
closest invalid case and verify the effect prevented. Control time,
randomness and async completion. Use real infrastructure when the guarantee
depends on it. For type guarantees compile a valid call and an expected
failure against the public API, including a variable when appropriate.

## Verify the policy

Use the project's existing commands. Check an allowed dependency and a
forbidden neighbor after a boundary change. Include type imports, aliases
and incoming edges. For Bretelles, use the [installed policy](architecture.md#javascript-and-typescript-policies)
and verify the normal command actually runs it. Keep supported package
exports intact. Decide which capabilities each caller needs before
widening an entry or adding a wiring exception.

For a critical decision with uncertain coverage, remove or invert its guard
in isolation and verify the intended test fails for the expected reason.
Investigate equivalent mutations and timeouts separately. Use Stryker
where configured. Keep production sources, mutation scope and test runner
conditions fixed when comparing suites. Verify test selection and report
scope before interpreting results. Avoid tests written solely for a score.

For a consolidation, identify the surviving check and show it catches the
original fault. Measure before claiming a speedup. Compare repeated runs
under equivalent conditions, separate cold and warm runs and measure the
full CI critical path. Preserve the first failure, revision, seed, shard,
worker count and logs before rerunning a flaky check. Replay under the
same load and then in isolation. Keep first-pass failures visible.
