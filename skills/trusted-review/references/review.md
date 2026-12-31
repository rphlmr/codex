# Review checks

Read the affected flow against the user's requirements and repository contracts.
For a diff, identify defects introduced by the change. For an explicitly
requested feature or codebase audit, assess the named scope as it stands.

Consider public APIs, stored data, callers, error behavior, tests, and docs.
Check repository fit and unnecessary complexity when they have concrete impact.
A missing state machine, duplicated helper, naming preference, or simpler
alternative alone is not a defect or release blocker.

For a changed lifecycle, trace a real caller through the transition and
effect. Compare with the statechart. For coordinated JS/TS workflows check
that XState v5 owns transitions and effects. Distinguish an existing working
implementation from a newly introduced custom engine. Check whether a caller
can bypass a guard, suppress an observation, or apply a stale result. Try
the nearest invalid case and verify which effect the owner prevents.

For React product changes, check for `useEffect` and wrappers that move a
workflow into the view. Verify unavoidable technical bindings release only
their own subscriptions and survive Strict Mode remounts.

Choose a counterexample that fits the changed guarantee. For a scoped read,
try an empty reply for the wrong selection. For a queued write, change
permissions while it waits and check both execution and replay. For an
atomic update, inspect what survives a partial failure or competing write.
For a portability claim, look for a second consumer that can run without
the original host. Report missing evidence separately from observed defects.

For each finding:
- Establish a reachable trigger, violated contract, and user or data impact.
- Link the smallest useful source location and supporting evidence.
- Attempt to disprove material findings against current code before reporting.
- Recommend the smallest correction and an appropriate regression check.

Keep unsupported suspicions out of actionable findings. Mention an unresolved
question only when it materially affects acceptance, with the exact missing
evidence. Distinguish source inspection from reproduced runtime behavior.
Omit harmless nits unless requested. Never invent findings to fill a report.

Use the bundled finding format when the bundled reviewer is used. Otherwise
choose a concise format suited to the scope. Report all supported findings,
actual checks, and material limits without imposing a separate artifact,
findings table, or fixed set of sections.
