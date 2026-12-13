# Sol Medium vs Astra Light

Run from this directory with Node 24, Git, npm and an authenticated Codex CLI
with access to both pinned models. Use a disposable environment without
sensitive files. The runner executes generated code and tests. Node permission
flags restrict the grader but are not a security boundary.

```sh
npm ci
npm run check
npm test
node runner.ts  # show the schedule without model calls
npm run pilot   # spends quota for up to 12 separate Codex sessions
```

## Experiment

Each model sees the same task and starting file in a fresh temporary Git
repository. Two rounds reverse the order for each task. CLI runs are sequential.
The runner ignores user TOML, requests workspace-write, disables fast modes
and delegation, and checks session traces for the requested model and effort.
Keep global instructions stable. Codex needs a writable home and local session
logging. CLI errors, timeouts (10 minutes), missing usage and unverifiable
profiles stop the batch. A failed grading check counts as a failed attempt.
Completed rows and raw logs stay in the ignored results directory. A new
invocation starts a fresh batch.

- Paging tests exclusive cursors, ties, hidden rows and immutable inputs.
- Cache tests shared loads, failures and races after invalidation.
- Subscriptions test unordered event replay, duplicates and state transitions.

The grader copies only the candidate solution and tests to a separate folder.
Acceptance requires strict TypeScript with unused checks, at least one passing
candidate test with no failures, all seven hidden tests and changes restricted
to the requested files. Hidden checks contribute 40 points for behavior and
20 for edge cases. They cannot establish maintainability or test relevance.

## Reading the results

For a blind review, give a reviewer only `blind.html` and record their scores
by random ID. Score maintainability /15, conventions /10, simplicity /10 and
test relevance /5. Match IDs in each attempt's `result.json` after review.
The runner leaves these judgments to the reviewer.

Open `report.html` for diffs, median wall time including startup, checks,
tool event counts and credit estimates. Failed commands are diagnostic,
not a count of repair attempts. Cost per success includes failed graded runs.
No successes means that ratio is undefined. Keep raw logs private.

The [Standard credit rates](https://learn.chatgpt.com/docs/pricing) in
`pilot.ts` are dated 2026-12-13. Refresh them before comparing future prices.
For one million tokens, uncached input / cached input / output are 50 / 2.5 / 250
for Sol and 200 / 10 / 1000 for Astra. Reasoning is included in output.
This estimates credit equivalents, not changes to a subscription allowance.

## Cloud pilot · 2026-12-13

Twelve independent cloud agents ran the same fixtures, two attempts per
model per task. The agents ran concurrently in separate folders. Times span
the first recorded command through the final check, excluding startup,
handoff and external grading. Do not pool these with CLI timings.

| Median seconds | Sol 6.2 Medium | Astra 6.3 Light |
| --- | ---: | ---: |
| Paging | 26.24 | 17.76 |
| Cache | 38.30 | 24.14 |
| Subscriptions | 36.68 | 22.23 |
| All six attempts per model | 34.89 | 21.82 |

Both profiles passed 6/6 attempts. No token telemetry or manual scores were
available. These small fixtures did not separate the profiles on correctness.
