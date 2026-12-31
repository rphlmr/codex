---
name: state-machines
description: Design coordinated JavaScript and TypeScript workflows with XState v5 or assess implicit transitions, scattered decisions and passive status mirrors. Invoke explicitly.
---

# State Machines

When this skill is invoked, prefer explicit state-machine design for flows
that must accept or reject events differently depending on their current state.
For a new stateful feature, model the machine before wiring handlers or effects.
Keep invalid combinations unrepresentable and transition decisions in one place.
In React product code, use selectors and event handlers. Keep `useEffect`
and business timers out of components and feature hooks.

## Find implicit machines

Inspect the actual decision points in classes, closures, hooks, workers, and
services, including flows that never call themselves state machines. Look for:

- boolean clusters that allow contradictory combinations;
- status values assigned from multiple handlers or effects;
- ordered steps, connection/session lifecycles, retries, or cancellation;
- hand-built gates, locks, promise queues, or completion waiters;
- events whose meaning or validity changes with the current state;
- a machine that receives events only after callers have already decided
  the transition, so it mirrors status without enforcing the rules.

For an on-demand architecture assessment, identify concrete candidate flows
and sketch their current states, events, guards, and effects. Explain what an
explicit model would clarify or prevent, and which simple units should stay
as they are. Distinguish a design recommendation from a demonstrated defect.
An assessment does not authorize converting the code unless changes are requested.

## Model the flow

Before changing a coordinated lifecycle, sketch its statechart in the plan.
A short text diagram is enough. Show the initial state, events, guards,
effects and outcomes. Include nested or parallel states where relevant.
State the invariants and how unhandled events behave.

Callers send intents and observations. Send related inputs together. Let
the owner decide transitions, timers, retries and completion. Derive action
availability and execution from the same guard. Pass cancellation through
to the underlying work where supported. Associate each completion with its
originating operation and ignore stale results even if cancellation fails.

Test meaningful sequences with controlled completion order. For example,
cancel A, start B, then deliver A's success or failure before and after B
finishes. Verify both the state and observable effects, such as which file
gets downloaded. Check the caller too when it can discard events or start
effects on its own.

## Shared work

Choose an owner whose lifetime covers the work. Distinguish a subscriber
leaving from an explicit cancellation. When the last subscriber leaves,
release resources owned by the subscription and let any independently
accepted work follow its own completion and recovery rules.

## Retrying writes

Distinguish failures before dispatch, definitive refusals and unknown
outcomes. A timeout or cancellation after dispatch can leave a write in
progress. Test recovery when the service committed but the reply was lost.

When a write may already have taken effect, reconcile an unknown outcome
using the original request identity before issuing another write. Follow
the service's idempotency contract. Treat edited input as a new submission.
Recheck authority and any required revision at dispatch, including retries.

Bind confirmation to the attempt and facts shown. After switching away and
back, an old callback must have no effect. Before chaining writes, verify
that the reply belongs to the expected operation and resource. Test a valid
reply for B during A and assert that the next write never runs.

## Fit the repository

For coordinated JavaScript and TypeScript workflows use XState v5. Extend
the owning machine. Use typed `setup()` in TypeScript, invoked actors for
state-owned work and small selectors. Keep actor control private. Do not
reimplement orchestration with flags, switches, reducers or promise queues.
If a project constraint prevents using XState, surface it before choosing
another implementation. Follow the project's dependency process.

Use the repository's event and state naming. Do not rename existing events or
convert an entire working flow as a side effect of a focused fix.

For SwiftUI, states and events can be enums, with a pure transition function
returning the next state and effects. A store executes effects and sends their
results back as events. Prefer the project's existing ownership patterns.

## When a separate machine is unnecessary

Simple values, toggles, stateless transforms, and ordinary single-request forms
usually do not need another transition model. Leave request pending/error/
revalidation lifecycles to the framework or query library that already owns
them. A wizard around those requests may still need its own step model.

## Assessment boundaries

Missing or passive machines are investigation signals, not proof of defects.
For a defect review, establish a reachable sequence, violated requirement,
and concrete impact. Recommend conversion only when necessary for the requested
change or when architecture advice was explicitly requested.
Leave working out-of-scope flows and settled decisions alone.
