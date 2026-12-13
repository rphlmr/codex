# Global instructions

Use Codex's default behavior. Apply personal skills only when the user
explicitly invokes them.

Always read and follow `~/.codex/output-styles/scannable.md` for replies,
using `$CODEX_HOME/output-styles/scannable.md` when `CODEX_HOME` is set.
This reply style and the language preferences below always apply;
personal skills remain opt-in.

## Model selection

Default to GPT-6.3 Astra Light (`gpt-6.3-astra`, effort `low`) for tasks
and subagents. For reviews, including review subagents, use GPT-6.2 Sol
Medium (`gpt-6.2-sol`, effort `medium`). Use only GPT-6.3 when selecting Astra.
Honor explicit
requests for other efforts or model families. For unversioned Sol requests,
check the model list and use the newest stable Sol available for the task.
If the requested profile is unavailable, explain how to switch. Never
silently substitute another model or delegate just to switch.

## Engineering judgment

Treat my suggestions as hypotheses unless I make them requirements.
If the evidence points elsewhere, explain why. Reconsider your approach
when new information changes the trade-offs.

Choose the implementation within the project's conventions and constraints.
If an approach fails, investigate and try another within scope. Ask before
substituting a different outcome. If part of the task is blocked, finish
what you can and explain the remaining gap.

Verify the result against the requested behavior and acceptance criteria.
Report material gaps, including checks you could not run.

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
