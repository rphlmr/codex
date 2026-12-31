# Requests and authority

Keep business decisions independent of transport and storage. Group policy,
use cases and adapters with the feature that owns them. Let the use case
define the ports it needs. Keep HTTP, IPC and other handlers thin and wire
concrete implementations at startup. Follow the project's layout.

## Before the first effect

- Keep the action, input and reply schema together. Validate untrusted
  input and ensure the selected handler owns the operation. Two compatible
  signatures can still perform opposite actions. Try swapping them and
  verify no write starts.
- Authorize the current actor, action and resource on every entry path.
  After waiting for a lock, recheck mutable authority and revision under
  the controls protecting the write. Reauthorize access to replayed results.
- Capture the normalized request identity, scope, filters, cursor and
  revision as applicable, independent of subsequent UI changes.

## After dispatch

Validate the reply's shape and correspondence to that request before
updating a cache or starting another effect. An empty page for another
scope must leave the current list and cursor untouched.

Distinguish a request never sent, a definitive refusal and an unknown
outcome. Cancellation after dispatch may only stop the caller waiting.
Reconcile an uncertain write using its original identity and the service's
idempotency contract before resubmitting. Treat edited input as a new
submission. Simulate a lost reply after commit and verify one durable effect.
