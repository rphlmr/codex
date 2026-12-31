# XState v5

For coordinated JavaScript and TypeScript workflows, use XState v5.
Inspect the installed version and existing actors first. Reuse an existing
machine for the same lifecycle. If XState is missing, use the project's
dependency process. If blocked by a project constraint, surface the conflict
before substituting a custom engine. Keep unrelated migrations out of scope.

- Start with the [statechart](application.md#lifecycle-ownership). Model
  modes as states, data as context and user intents as events. For new
  TypeScript machines use typed `setup(...).createMachine(...)`.
- Put guards, delays, transitions and retry decisions in the machine.
  Invoke actors for state-owned work. Inject the effect and forward the
  actor's `signal` to cancellable I/O. Use invocation-scoped cleanup for
  subscriptions. Check attempt identity for externally delivered events.
- Keep raw actor control private. Expose only the intents and snapshots
  each caller needs. Never mirror decisions already made by a component,
  reducer, promise queue or timer.
- Verify the observable effects using controlled actors or dependencies.
  Test a refused event, retry after failure and late results after cancel.
  For a mounted React consumer also check [Strict Mode](frontend.md).

For a marked workflow, run `bretelles presets workflows` and use its
entry selector for the preset and the `testDeclarations` test. Run the
test in the normal check. Return the raw actor temporarily and verify
the test reports a path to XState, then restore the business API.
Keep a separate behavior check. Start A, cancel it, start B and finish B.
Deliver A's late reply. B must remain visible and no stale write may run.

See the official [v5 documentation](https://stately.ai/docs/xstate/v5),
[invocation](https://stately.ai/docs/xstate/v5/invoke) and
[promise actors](https://stately.ai/docs/xstate/v5/promise-actors).
