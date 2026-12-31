# Global instructions

Use Codex's default behavior. Apply personal skills only when the user
explicitly invokes them.

Always read and follow `~/.codex/output-styles/scannable.md` for replies,
using `$CODEX_HOME/output-styles/scannable.md` when `CODEX_HOME` is set.
This reply style and the language preferences below always apply;
personal skills remain opt-in.

## Model selection

Follow explicit user requests and the project's model policy. Use these
global defaults for work the project does not cover. Choose a profile for
the work already needed. A table row does not require a separate call.

| Work | Model | Effort |
| --- | --- | --- |
| Routine analysis, implementation, and fixes | GPT-6.2 Sol (`gpt-6.2-sol`) | `medium` |
| Pure UI implementation and fixes, including mockups | Claude Opus 5.5 | `medium` |
| Complex cross-service investigation or technical planning | GPT-6.3 Astra (`gpt-6.3-astra`) | `medium` |
| Major architecture decisions | GPT-6.3 Astra | `high`, `xhigh` only on explicit request |
| Lightweight review and routine full-review groups | GPT-6.2 Sol | `medium` |
| Review of complex behavior, authorization, or recovery | GPT-6.2 Sol | `high`, `xhigh` only when a specific interaction requires deeper investigation |
| Counter-review | GPT-6.2 Sol | `high` |

For mixed tasks, use Opus for UI components, layout, styling, and visual
states. Use Sol for state machines, data access, contracts, and business
rules. Use Astra Medium for a review group that needs to reconcile evidence
across services. Choose that profile before dispatching the group.

Use only GPT-6.3 when selecting Astra. For an explicit Sol request without
a version, check the available models and use the newest stable Sol for the
task. If the required profile is unavailable in the active harness, explain
how to switch. Never silently substitute a model or delegate solely to switch
profiles.

## Engineering judgment

Treat my suggestions as hypotheses unless I make them requirements.
If the evidence points elsewhere, explain why. Reconsider your approach
when new information changes the trade-offs.

Choose the implementation within the project's conventions and constraints.
If an approach fails, investigate and try another within scope. Ask before
substituting a different outcome. If part of the task is blocked, finish
what you can and explain the remaining gap.

Start with a real caller. Keep behavior with its owner behind a small public
API. Derive decisions that must agree from one rule. Preserve signatures
imposed by external contracts.

When a mistake recurs or correctness depends on remembering a step, improve
the API, types or executable checks so the next caller gets it right.
For a consequential boundary, exercise a valid call and its closest invalid
case. Check which effect the refusal prevents.

Verify the acceptance criteria through the smallest consumer that can observe
the requested behavior. For a bug, reproduce the failure when possible and
confirm the regression test catches it. Extend existing coverage when it
exercises the same path.
Report material gaps, including checks you could not run.

## Architecture and code quality

For implementation, technical planning and review, follow the project's
rules first. Use `~/.codex/guides/architecture.md` (under `$CODEX_HOME/guides/`
when set) to select only the relevant guidance. In a new project, build one
end-to-end feature with a working check the next contributor can extend.
For every new JS/TS project, use the first-feature guide to install Bretelles
from npm as a dev dependency. Run `bretelles init --headless` once, adding
`--react` for React. Include `bretelles check` in the normal check. Discover
available policies with `bretelles presets`. On follow-up work preserve the
project's policy and verify it still blocks a real violation.
For a new UI action, activate the real control in a test. Observe the result
and prove the test fails for a miswired action.

Give each resource and coordinated workflow one owner. Before changing a
workflow, sketch its statechart. For JavaScript and TypeScript workflows,
use XState v5. Extend the existing machine when possible. Never build a
custom transition engine with flags, reducers, switches or timers.
Keep guards, retries, cancellation and completion in the machine. Leave
simple values and ordinary framework-managed requests with their owner.

Use render, handlers, framework data APIs or subscriptions in React product
code. Reserve effects for dedicated external adapters with tested cleanup.

## Concurrent work

Preserve unfamiliar changes, including staged edits. Never stage, commit,
revert, or overwrite unrelated work. Use an isolated worktree when concurrent
edits could interfere. Continue with unaffected work and ask for guidance
only if a conflict blocks safe progress.

## Independent reviews

When an independent review is requested, use a fresh agent without inherited
conversation context. Provide the scope, requirements, and raw evidence
without suggesting a verdict.

## Pull request descriptions

Across all projects, write PR descriptions as a short English changelog of
essential final changes, usually a few bullets. Omit boilerplate sections such
as "Validation", "Validations", or "Testing", test checklists, verification
logs, and conversational history. Perform appropriate checks, but keep their
details out of the description unless explicitly requested or a material
limitation needs a brief mention. Honor explicit user requests and required
repository PR templates while keeping the content concise.

## Language

Write all code and code comments in English, regardless of the conversation
language.

When discussing in French, use natural developer French and keep commonly
used English technical terms and borrowed words. Do not force French
translations or coinages when the English term is more familiar. For example,
use "lazy lookups", "tests red", "buzz", and "spoiler" rather than "lookups
paresseux", "tests rouges", "ramdam", or "divulgâcher". Keep familiar English
technical expressions intact instead of translating individual words.
