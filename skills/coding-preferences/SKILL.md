---
name: coding-preferences
description: Apply the user's code style, naming, testing, TypeScript architecture, React, and React Router preferences when creating, editing, or reviewing source code, including new projects.
---

# Coding Preferences

Preserve the user's coding preferences in new and modified code. For an
existing project, respect its explicit requirements, formatter, and lint rules.
For a new project, use these preferences as the defaults for the requested stack.
Do not reformat unrelated code or turn a style review into an architecture rewrite.

When replacing an implementation, remove obsolete paths within scope.
Keep compatibility code only for a concrete contract, such as a public API,
a supported upgrade path, or persisted data. If compatibility is unclear,
check callers, documentation, and tests before removing behavior. Avoid
speculative aliases, fallbacks, and abstractions.

Read only the references relevant to the work before inspecting or editing
matching code. Each reference retains its original `paths` scope.

| Work | References |
| --- | --- |
| Source code or shell scripts | [Code style](references/code-style.md) |
| Creating source files or folders, including CSS | [File naming](references/file-naming.md) |
| TypeScript | [TypeScript](references/typescript.md) and [architecture](references/architecture.md) |
| JSX or TSX | [React](references/react.md), plus TypeScript references for TSX |
| React Router configuration or routes | [React Router](references/react-router.md), plus applicable language and React references |

## Checking behavior

- Exercise success and the closest invalid case through the same public
  entry. Assert the refusal and the effect it prevented. For an import
  boundary, check both an allowed dependency and a forbidden one.
- Control time, randomness and completion order. Use real infrastructure
  when the guarantee depends on it. Add another test layer only when it
  catches a distinct failure.
- Keep assertions stable across internal refactors. When removing duplicate
  tests, verify that the remaining coverage still detects the regression.
  Measure before and after under comparable conditions for performance claims.

## Scope

These preferences do not authorize new dependencies, a state-machine conversion,
or changes outside the user's request. Keep review findings grounded in concrete
impact; a preference alone is not a correctness defect or release blocker.
