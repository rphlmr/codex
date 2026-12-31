# Desktop, CLI and MCP

Apply the sections for the hosts the project actually supports. Keep a
single-host tool small. A second host reuses the first feature's operation
and supplies its own adapters. Add no speculative transports or registries.

```text
Desktop view → preload / IPC → Desktop main ┐
CLI command → argument parser              ├→ application operation → injected port → API or local runtime
MCP tool → input schema                    ┘
```

- Define the operation, input, result and expected failures with the owning
  feature. Each host explicitly exposes only the operations it supports.
  Keep a shared policy in the operation or the authoritative service.
- Desktop renders typed data and sends intents. Validate IPC at the trusted
  boundary. Keep privileged handles, credentials and executor control in
  the owning process. A CLI or MCP caller must work without a window.
- CLI parses arguments, translates outcomes into exit codes and keeps
  machine-readable output on stdout and progress or diagnostics on stderr.
  MCP validates tool input and returns a result shaped for its caller.
- Compose services once per required lifetime. Pass selection, scope,
  cancellation and progress per invocation. Give independently accepted
  work an owner that survives a disconnected client.
- Authorize every path using the current actor and resource. See
  [requests and authority](server.md) for retries and reply matching and
  [execution](runner.md) for durable work.

For example, Desktop's history panel and a CLI history command can both call
`jobs.history({ projectId, cursor, signal })`. Each adapter translates its
own input. The operation owns cursor scope and the service enforces access.
Adding an MCP tool should require no copy of either decision.

In JS/TS, use `bretelles presets hosts` to map the actual host roots and
shared application code. Check a public call from each host and an illegal
cross-host import. Use `electronIpc` for Electron transports and
`operationRegistry` when a registry really exists. Review the allowed
channels and exposed operations separately. An import cannot prove that
the handler is reachable or enforces the correct permissions.

Test one allowed and one denied request through each affected entry.
Verify that an unsupported operation cannot be dispatched, that the CLI
works without Desktop, and that detaching one observer leaves other
subscribers and independently accepted work intact when applicable.
