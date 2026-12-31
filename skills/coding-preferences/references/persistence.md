# Persistence

Keep storage and ORM types inside the persistence adapter. Expose operations
named for the decisions callers make and return only the fields they need.
Keep the physical schema and its migrations in sync.

## Atomic changes

Start with the invariant that must survive a partial failure or concurrent
writes. Put the dependent database changes in one transaction. Use database
constraints for guarantees the store can enforce. Protect decisions based
on mutable reads with a conditional write, locking or appropriate isolation.

For example, when two callers reserve the last seat, run both requests
against the same disposable database. Verify that only one reservation
commits and capacity stays consistent. Force a failure after the first
write and inspect the persisted state after rollback. Check external
effects separately because a database rollback cannot undo them.

## Reads

Check how query count grows with the number of records. A list that issues
one extra query per item deserves investigation. Inspect the query plan
with representative data before adding an index.

Give paginated queries a deterministic order with a unique tie breaker.
Include the ordering fields in a keyset cursor and keep it scoped to the
same filters and ordering. Test tied values across a page boundary and
check for missing or duplicate records.
