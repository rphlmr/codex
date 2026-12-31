# Qualifying an isolated execution profile

Treat the checkout, workload and its output as untrusted. Keep the privileged
execution socket with the controller. Give workers a scoped operation on their
own attempt. Define the allowed profile explicitly.

## Admission and cleanup

```mermaid
stateDiagram-v2
    [*] --> Admitted
    Admitted --> Ready: validate manifest and snapshot the plan
    Admitted --> Cleaning: reject or cancel
    Ready --> Starting: authorize and persist intent
    Starting --> Active: guest confirms startup
    Starting --> Cleaning: failure or cancellation
    Active --> Active: authorize operation on owned resource
    Active --> Cleaning: finish or stop
    Cleaning --> Held: termination uncertain
    Held --> Cleaning: reconcile original attempt
    Cleaning --> [*]: confirm cleanup and persist outcome
```

Generate and store the plan outside the checkout. Use that same plan for
cleanup. Scope resources by lease and keep the supervisor responsible for the
slot and result. For a restricted Compose profile, admit preloaded images,
non-root identities and command arrays. Let the controller supply networking,
resource limits and capability restrictions. Deny pulls, host mounts, socket
access, implicit volumes, ports, builds and credential grants unless explicitly
part of the supported profile.

## Release evidence

- Verify host isolation and network policy on the supported host. Check expected
  in-project reachability, cross-project isolation and denied external egress.
- Use synthetic secrets to verify environment isolation and output redaction.
  Qualify production enrollment and credential delivery separately.
- Exercise two concurrent workloads. Cleaning one must leave the other usable.
- Verify artifact signatures, payload digests and executable version before
  activation. Exercise rejection of modified inputs. Record which signing,
  notarization and distribution paths the test actually used.
- Interrupt the supervisor with active work. Recover the original attempts
  without replay. Withhold a cleanup endpoint and check that its slot remains
  held until reconciliation. Verify the journal records one durable result
  for each interrupted attempt.
- Exercise draining during update, unclaimed work, restart on the same disk,
  stop after CLI disconnect and interruption of a drain. Verify singleton
  ownership across launch directories and confirmed worker exit.
- Record platform, guest, workload, real dependencies, fixtures, logs and
  residual gaps. Qualify forced power-off independently of graceful recovery.
