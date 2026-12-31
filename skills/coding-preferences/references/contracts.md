# Request and response contracts

## Before dispatch

Keep the action, input and reply schema together. When several operations
accept the same input, check the selected handler before the first effect.
For example, sending an approval to the rejection handler must fail before
either operation changes the record.

Capture the normalized request facts needed to recognize its reply. For a
read, this can include the resource, scope, filters and page cursor. For a
write, include the operation, target, request identity and expected revision
where applicable. Keep this snapshot independent of mutable UI state.

## At the point of use

Enforce permissions for the current caller, action and resource through
every entry point. If a write waits for a lock, recheck mutable permissions
and revision under the same concurrency controls that protect the write.
On replay, authorize access to the recorded result again. A receipt records
what happened. Current permissions determine who may read it.

Check reply shape and correspondence to the captured request before
discarding identifying fields, updating a cache or starting another effect.
Use the protocol's correlation mechanism. For a paginated read, test a
well-formed empty page for another scope. The current list and cursor must
remain unchanged. Row IDs alone cannot establish scope on an empty page.

## Delivery failures

Preserve what the transport and service can establish across adapters.

| Evidence | Meaning for the caller |
| --- | --- |
| Dispatch never started | The operation was never sent. |
| The service definitively refused the operation | Surface the refusal and its reason. |
| Dispatch may have occurred and the reply was lost | The outcome is unknown. Reconcile using the original request identity before resubmitting. |

Cancellation after dispatch can stop the caller waiting while the service
continues. Test a lost reply after a successful write and verify that
recovery leaves only one committed effect.
