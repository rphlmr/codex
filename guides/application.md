# Workflow ownership

## Lifecycle ownership

A workflow needs coordination when the current state changes which events
are legal or which effects may run. Examples include a cancellable export,
a reconnecting client and a queue with backoff. A boolean preference,
a pure transformation or a single framework-owned request usually needs
no additional lifecycle.

Before changing a coordinated flow, sketch its statechart in the plan.
Show initial state, meaningful events, guards, effects and outcomes.
Cover refusal, failure, cancellation, timeout, retries and recovery where
applicable. Include nested or parallel states only when they affect behavior.
A few lines of text are sufficient.

Use [XState v5](xstate-v5.md) for JavaScript and TypeScript workflows.
Extend the owning machine. Keep other stacks idiomatic and use their
existing orchestration facilities. Avoid parallel implementations.

- Callers send intents and observations. Send related inputs together.
  The owner decides acceptance, order, timing, cancellation and completion.
  Derive availability and execution from the same guard.
- Keep the machine private. Expose domain operations and a read-only
  snapshot or subscription. Inject services to perform effects and pass
  cancellation through to the underlying operation.
- Choose the narrowest owner that spans all consumers. Detaching a listener
  releases its subscription. A user cancellation is a separate intent.
  Independently accepted work can outlive every subscriber.
- Associate each result, error and progress update with the originating
  attempt. A stale completion must have no observable effect even when
  cancellation fails. For writes, [reconcile uncertainty](server.md)
  before retrying.

In review, compare the statechart with the real caller through the effect.
Look for commands, timers or filtered observations that decide a transition
outside the owner. Test cancel A, start B and deliver A's success or failure
before and after B finishes. Check both the visible result and side effects.
