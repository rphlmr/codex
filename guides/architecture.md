# Architecture

Follow the repository's contracts, public entry points and tests. For an
existing feature, trace the caller to the decision and the effect. Change
only the affected path. Preserve supported callers and stored data.

## Select guidance by responsibility

Use the relevant rows during planning, implementation and review. These
guides apply directly, without invoking a personal skill.

| When the change involves | Read |
| --- | --- |
| A new project or its first feature in a new area | [First feature](greenfield.md) |
| Feature boundaries, signatures, test design or consolidation | [Code quality](code-quality.md) |
| Desktop, CLI, MCP, IPC or an operation shared across hosts | [Host composition](hosts.md) |
| Coordinated behavior, asynchronous ordering or resource lifetime | [Workflow ownership](application.md) and, for JS/TS, [XState v5](xstate-v5.md) |
| UI, subscriptions, routing or React effects | [Frontend](frontend.md) |
| API contracts, permissions, dispatch or replay | [Requests and authority](server.md) |
| Storage, migrations or concurrent writes | [Persistence](database.md) |
| Execution, interruption or recovery | [Runner](runner.md) |
| Isolated workloads or release qualification | [Isolation and qualification](execution-qualification.md) |
| Code review or PR preparation | [Review](review.md) and the affected responsibility |

## JavaScript and TypeScript policies

Read the project's `bretelles.config.ts` and normal check command first.
Use the installed CLI's `bretelles presets` to discover available policies,
`bretelles presets <name>` for a working config and `bretelles presets extend`
for a reusable extension. Add `--json` for structured output. Use
`bretelles check --discover` to inspect the actual project. Keep project
paths, grants and exceptions in its config. Follow [first feature](greenfield.md)
for setup and verification.

## Composition

Give callers a product operation with a small contract. Keep policies and
pure decisions independent of the runtime. Supply I/O at the point where
the application knows which implementation and lifetime it needs.

| Actual need | Smallest useful mechanism |
| --- | --- |
| A single effect | Inject a function |
| Operations with shared dependencies | Create a service once per required lifetime |
| Interchangeable implementations | Define the port the caller needs and inject adapters |
| One customizable step | Expose a typed hook for that step |
| A coordinated workflow | Give the machine ownership of the transitions and invoked effects |
| Runtime selection | Register capabilities explicitly and grant only the dependencies they need |
| Stored configuration | Validate a declarative manifest and bind implementations at runtime |

For an interchangeability claim, substitute another implementation through
the same public operation and exercise the real caller without changing its
business logic. For portability, compile or run a second consumer outside
the original host using only declared dependencies.
