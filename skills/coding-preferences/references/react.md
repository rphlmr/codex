---
paths:
  - "**/*.{tsx,jsx}"
  - "**/use-*.{ts,js}"
---

# React

- Derive values during render instead of synchronizing derived state.
- Keep `useEffect` out of product components and feature hooks. Use handlers,
  router APIs, selectors or `useSyncExternalStore` as appropriate. Never
  substitute a wrapper or another effect hook to bypass the boundary.
  Isolate unavoidable external bindings in dedicated technical adapters.
  Verify setup, cleanup and remount under root Strict Mode.
- Keep state as local as practical.
- Give shared work the narrowest owner that spans all subscribers. Keep
  work that must survive navigation outside the departing view. Cleanup
  releases that view's subscription. Mount two consumers, unmount one and
  verify the other still receives the result. Check that remounting leaves
  no duplicate subscriptions.
- Load and mutate data through the framework's data APIs when the app has
  them, such as React Router loaders, actions, and fetchers, and read pending
  and error state from `useNavigation`, `fetcher.state`, and the error
  boundary. Keep ordinary route requests there. For a coordinated workflow
  let XState v5 invoke an injected effect when it needs the actual outcome.
- Build React Router code from the reactrouter.com page that covers it
  (routing, data loading, actions, fetchers, pending UI, revalidation), not
  from memory or the router's source, and name that page when explaining a
  choice.
- Write UI text plain and short: name the concrete action in everyday words
  ("Allow AI edits?"), not an internal concept ("Trust Shared transfers?"),
  with one idea per line.
- Preserve accessibility and loading, empty, error, and disabled states.
- Match the existing component, state-management, and styling architecture.
- For visual changes, render and inspect the result when the environment
  supports it.
