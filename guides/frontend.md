# Frontend

Group a screen, its data entry points, components and tests with the feature
that owns them. Keep presentation and transient edits local. Derive values
directly. Keep transport, persistence and business policy behind product
operations. Preserve accessibility, loading, empty, error and disabled states.

## Routing

Use framework data APIs for ordinary requests. With React Router, keep the
screen, loader and action together where needed. Derive shareable filters,
order and pagination from the URL. Open a filtered link, change a filter
and navigate back. Check the visible controls and records at each step.

## React without product effects

Keep `useEffect` out of product components and feature hooks. Do not hide
it in a wrapper or substitute `useLayoutEffect`, a timer or a different
effect hook to bypass this boundary.

| Need | Use |
| --- | --- |
| A derived value | Compute it during render |
| An explicit user action | An event handler or framework action |
| Route data, navigation or revalidation | The router's data APIs |
| An external snapshot | An existing selector or `useSyncExternalStore` |
| Coordinated behavior | A feature-owned XState v5 workflow |
| An imperative widget or browser binding with no existing adapter | A dedicated technical adapter with setup and cleanup |

Keep a necessary binding specific to its external system. Expose a narrow
API and no general-purpose effect hook. Scope exceptions to the specific
adapter and keep unrelated checks active.

For new React apps use the [React starter](greenfield.md#new-javascript-and-typescript-projects).
Consult `bretelles presets react` before scoping a binding exception.
Verify an allowed subscription and a forbidden effect through the app's check.

Exercise each new consequential action through the rendered control.
Observe the resulting request or visible change. Temporarily disconnect
or misroute the handler and confirm the test fails for that reason.

Forward intents and observations to the [workflow owner](application.md).
A component must never choose the next workflow state or orchestrate
business timers. Keep a shared actor with the nearest owner spanning its consumers.
Work that survives navigation belongs outside the departing view.

Mount two consumers, detach one and check the other still receives updates.
Remount and check for duplicate subscriptions. For mount-triggered work,
use root Strict Mode and control both attempts. Verify cleanup retires the
first, its late success or failure cannot replace the second, and a current
failure remains actionable. Use invocation-scoped subscriptions and cleanup
when the same resource restarts.

Reuse the project's design system. In shadcn projects check the existing
registry and theme before changing primitives. Render and inspect visual
changes when the environment supports it.
