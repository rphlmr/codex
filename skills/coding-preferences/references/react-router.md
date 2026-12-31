---
paths:
  - "**/react-router.config.{ts,js}"
  - "**/routes.{ts,js}"
  - "**/routes/**/*.{ts,tsx,js,jsx}"
  - "**/root.{tsx,jsx}"
---

# React Router

- Keep shareable filters, sorting and pagination in the URL. Derive the
  visible controls and loader inputs from the same search parameters.
  Open a filtered URL directly, change a filter and navigate back. Check
  both the controls and the displayed records after each navigation.
  Keep transient edits local until the user applies them.

- A state machine that drives a save only declares a save actor, and the
  component provides it with `.provide()`. The machine never imports React
  Router.
- Implement the provided save with `fetcher.submit` when the machine only
  needs to know the save finished. `fetcher.submit` resolves to `void` once
  the action and revalidation finish, even when the action throws or is
  aborted, so the outcome reaches only `fetcher.data` and the error boundary.
  When the machine needs the outcome (its data, or success vs failure),
  call the injected service from the provided actor.
