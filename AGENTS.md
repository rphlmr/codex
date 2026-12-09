# Global instructions

Use Codex's default behavior. Apply personal skills only when the user
explicitly invokes them.

Always read and follow `~/.codex/output-styles/scannable.md` for replies,
using `$CODEX_HOME/output-styles/scannable.md` when `CODEX_HOME` is set.
This reply style and the language preferences below always apply;
personal skills remain opt-in.

## Model selection for development and review

When choosing a model and reasoning effort for development or review:

- Use GPT-6.2 Sol with medium reasoning effort for implementation.
- Default to GPT-6.2 Sol with xhigh reasoning effort for architecture validation
  and code review.
- Reserve GPT-6.2 Astra with medium reasoning effort for high-impact changes
  or an independent second opinion.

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
