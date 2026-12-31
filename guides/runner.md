# Execution and recovery

Use these checks for work that owns processes, jobs or isolated resources.
Keep one owner for each attempt from admission through cleanup. A screen,
CLI or transport can disconnect while a job continues.

- Validate the requested operation and its scope. Give executors only
  the capabilities needed for the current attempt. Keep the execution
  contract independent of a particular executor.
- Record the attempt identity and intent before a durable side effect.
  Distinguish a stop request from confirmed termination. Propagate
  cancellation and preserve ownership while the outcome is uncertain.
- Recover the original attempt on restart. Reconcile before replay,
  record one durable outcome and release capacity only after cleanup
  is confirmed. An old callback cannot release a newer attempt's resources.
- Exercise interruption, restart and cleanup using the real executor.
  Hold back termination confirmation and verify a competing attempt
  cannot claim the resource. Check that other workloads remain usable.

Use [workflow ownership](application.md) for coordinated transitions and
[isolation and qualification](execution-qualification.md) for isolated workloads.
