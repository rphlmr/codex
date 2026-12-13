# Portable benchmark

Twelve synthetic tasks exercise common engineering and writing skills. All inputs are invented and included here. No project checkout, customer data or historical output is required. Results from other suites do not describe these examples.

| Area | Tasks |
| --- | --- |
| Async work | Serial printing, latest search, renderer startup, retry after partial failure |
| Data and tooling | Catalog comparison, URL suffixes, dependency alignment, sensor attribution |
| Review and writing | Architecture review, tutorial, migration guide, API reference |

## Run

From benchmarks, install dependencies with Node 24 and npm ci. Preview and check run offline without calling models. Check confirms that each code starter fails its hidden test and each reference passes strict TypeScript and the hidden test.

```sh
node portable/run.mjs preview
node portable/run.mjs check
```

Live runs require an authenticated Codex CLI, local session logging and access to the profiles below. Use a disposable development environment. The runner executes generated code with Node permission flags. These flags are not a security boundary.

```sh
# 36 submissions and 12 blind reviews
node portable/run.mjs run portable-first
node portable/report.mjs portable-first

# Optional repeat with 24 new submissions and 12 new reviews
node portable/run.mjs run portable-second portable-first
node portable/report.mjs portable-second
```

The first batch rotates Sol 6.2 Medium, Astra 6.3 Light (low) and Astra 6.3 Medium. The repeat reverses the relative order of Sol Medium and Astra Light on each task. Keep the first batch for paired review. Repeating a command with the same batch name resumes completed submissions when the manifest matches. Interrupted calls may consume quota again. Use one writer per batch.

The runner sends a fresh Astra 6.2 Medium reviewer the brief, starter, randomized patches and check outcomes for each task. The repeat regrades all four copies together without model or round labels. The reviewer must support any critical veto with a concrete failure inside the stated contract. This is a cooperative blind comparison with one automated judge per task. Style may still identify a producer.

Code must pass strict compilation, candidate tests and hidden tests. Writing is assessed by review. All tasks require in-scope edits, at least 80/100 and no critical defect. See cases.mjs for the rubric. Compare accepted counts alongside latency and estimated credits. Rates come from the shared pilot. Review usage is recorded separately.

Outputs stay under the ignored results directory. Open report.html or inspect report.md, report.json and runs.csv. Keep raw batches private. Logs, diffs and generated text can contain local or identifying information.
