# Persistence

Keep schemas and queries with the owning feature. Keep ORM types private
and return projections named for the caller's operation. Update the schema
and migration together. Follow the repository's migration history and
preserve applied migrations.

## Writes and upgrades

Define the invariant that must survive a partial failure or concurrent
writes. Group dependent changes in one transaction. Use constraints,
conditional writes, locks or appropriate isolation for mutable decisions.
Recheck authority at the point of use. Verify external effects separately.

Exercise competing writers against the real storage engine. Fail after
the first write and inspect the persisted state after rollback. For
file-backed formats distinguish format version from write revision.
Reopen an older fixture after migration and preserve unreadable or future
data without overwriting it.

## Reads

Check how query count grows with result size. Inspect the query plan with
representative data before adding an index. Give pagination a deterministic
order with a unique tie breaker. Scope the cursor to the same ordering
and filters. Test tied values across a page boundary for gaps and duplicates.

## Drizzle and PostgreSQL

When used, keep one Drizzle definition per table in its owning adapter.
Derive physical types from the schema. Add a migration for a change to an
applied schema. Verify database guarantees against disposable PostgreSQL
with real constraints, transactions and isolation.
