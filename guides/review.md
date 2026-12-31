# Review

Identify the requested scope, revision and any local changes. For a PR,
inspect the full diff from the merge base. For each changed behavior,
trace a real caller to the decision and the observable effect. Consult
only the affected [responsibilities](architecture.md).

- Check that callers use the public operation and cannot bypass its
  authority. Ask what concrete need justifies a new layer or dependency.
  For a substitution claim, exercise the caller with another implementation.
- Compare coordinated workflows with their statechart. Trace the nearest
  refused event. Could a caller suppress an observation, decide a transition,
  cancel another subscriber's work or apply a stale result?
- Identify the distinct regression each test catches. When tests are
  consolidated, check the surviving test still detects the fault. Suggest
  removing redundant coverage as readily as adding missing coverage.
- Check the relevant verification command exercises the changed rule.
  A passing import check alone cannot prove lifecycle or authorization.

Report demonstrated findings with location, reachable scenario, impact
and the smallest correction. Attempt to disprove material findings.
Distinguish a preference from a defect and missing evidence from an
observed failure. State what ran and what remains uncertain. Independent
review requires a fresh context when requested. Review grants no authority
to publish or merge.
