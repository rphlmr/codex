# Codex on Drizzle Run

From the repository root, use Node 24, Git, npm and an authenticated Codex CLI
with both models available. Use a disposable development environment for
generated code. Vitest executes submissions locally outside the Codex sandbox.

```sh
cd benchmarks
npm ci
npm run drizzle:preview   # schedule and empty results/preview.png, no calls
npm run drizzle:check     # historical controls only, no calls
npm run drizzle           # runs the controls, then spends quota on 18 attempts
```

By default the first check clones Drizzle Run without a checkout into the
ignored results directory. To use an existing full clone, set
`DRIZZLE_RUN_DIR="$HOME/workspace/drizzle-run"` in the environment. The runner
reads committed objects only. It never switches branches in that repo.

## Tasks

Each case starts with selected files from the parent of the linked commit.
The runner creates a fresh Git repo per attempt. It holds back the target
solution and regression suite until grading. Dependencies are shared via
node_modules. This is a cooperative benchmark, not isolation against deliberate
search for solutions. Public fixes could appear in training data.

| Source | Scope | Historical baseline | Reference |
| --- | --- | ---: | ---: |
| [#20](https://github.com/rphlmr/drizzle-run/pull/20) | Recorded SQL links, timeline and Story attribution | 39/50 | 50/50 |
| [#14](https://github.com/rphlmr/drizzle-run/pull/14) | Postgres tags in the worker protocol, replay and transaction roles | 29/45 | 45/45 |
| [#9](https://github.com/rphlmr/drizzle-run/pull/9) | XState publishing, listing failures, frozen retries | 3/8 | 8/8 |

These are scoped replays, not full PR implementations. The first two cases
use upstream tests from the fixed revision plus new checks. The third uses
the original machine, topic definitions and local typed adapters for storage,
digest and network services. The tests exercise transitions without a browser.
The host's full event pipeline, real network and persistence are out of scope.

## Measurement

Each profile receives every task twice. Profile order rotates across tasks
and reverses on round two. Attempts run sequentially with the same Codex CLI
settings as the [pilot](../README.md). Wall time includes CLI startup and agent
checks. Setup and external grading are excluded. The profile check requires
local session traces. A pass requires all hidden tests, strict compilation of
the scoped production code, a passing candidate test suite and in-scope edits.
Review diffs separately for test relevance and maintainability.

The CLI prints a resume command. Use it with the same commit, Node and CLI
versions after interruption. Completed attempts, including graded failures,
are retained. Incomplete attempts are archived and retried and may consume
quota again. Their costs are outside the completed-run estimates.

```sh
npm run drizzle:resume -- results/drizzle-<batch>
```

On macOS Finder reveals the finished 1600 × 900 English **twitter.png**.
The same directory contains **report.md**, **runs.csv** and **report.json**
with aggregate and per-attempt data, sources and runtime versions. Estimated
Standard credit rates are in the pilot README. Credits per pass divide the
cost of all graded attempts by the number accepted. No wins gives n/a.
A small sample cannot establish model rankings beyond these cases.

Keep numbered directories private. They contain patches, session IDs,
event streams and logs. Review the four exports before sharing. Nothing is posted.
