---
name: pr-changelog
description: Write short PR changelogs or release notes from the complete committed branch changeset. Does not open a PR.
---

# PR Changelog

Read [the comparison and writing guidance](references/procedure.md), then
write the requested text in the current chat. No particular model or subagent
is required. Default PR descriptions to a short English changelog of essential
final changes, without validation boilerplate. Preserve explicit requests for
language, audience, and format.

This skill describes committed changes only. If the request explicitly needs
uncommitted work, return:
PR-changelog supports committed branch changes only.

A different workflow is required to summarize uncommitted work.
