# Branch descriptions

## Establish the comparison

Use local Git state only. The end of the comparison is local `HEAD`, including
unpushed commits. Use the user's supplied base; otherwise infer it from locally
recorded remote-default refs, then unambiguous conventional base branches.
The feature branch's upstream is not automatically its PR base.
Ask for a base if the available candidates remain ambiguous.

Compute `git merge-base HEAD <target>`. Inspect history and the effective diff
from that merge base to `HEAD`. For large branches, inspect by meaningful area;
statistics alone are insufficient. Include every meaningful final outcome,
rather than narrating commits or temporary implementation states.

Exclude staged, unstaged, and untracked changes. Mention their exclusion when
the worktree is dirty. If no branch-specific commits exist, say so.
If Git context or the merge base cannot be established, report the limitation.

## Write for the reader

Lead with the concrete problem and resulting behavior. Include compatibility,
migration, public API, or operational implications only when supported.
Write PR descriptions as a short English changelog, usually a few bullets
covering essential final changes across the complete changeset. Omit
boilerplate headings such as "Validation", "Validations", or "Testing", test
checklists, verification logs, and conversational history. Include validation
details only when explicitly requested or a material limitation needs a brief
mention. Honor explicit user requests and required repository PR templates
while keeping the content concise. Release notes describe externally
observable changes and follow the requested language and format.

When the base was inferred, disclose it before the description:
`> Comparison target: <target> (inferred from local Git metadata).`

Distinguish tests added from tests actually run. Do not infer passing CI,
deployment, motivation, or compatibility from filenames or commit messages.
When validation evidence is requested, preserve its actual limits.

Return only the requested copyable Markdown. Do not create a PR, change Git
state, contact remotes, or run builds and tests solely to write the description.
