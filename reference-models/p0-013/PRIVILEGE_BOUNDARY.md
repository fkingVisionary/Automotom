# The privilege boundary of the start of a venture

R4 and R5 showed that the design at `471f0b3` lets the owner of the start's transaction, venture
management, defeat the checks that govern it with ordinary SQL: setting deferred constraints
immediate, updating or deleting rows, borrowing a transaction id, or, for a privileged role,
disabling triggers through `session_replication_role`. The supervisor has decided that venture
management must not control or disable the enforcement boundary. This file sets out the boundary
the model tests (`src/postgres/boundary.ts`), what PostgreSQL 16 actually guarantees about it, and what
it does not. It is a recommendation for the design; nothing here is implemented in production.

**The second independent review found that this boundary is correct only at READ COMMITTED, which
it does not enforce (RV1, critical), and three further defects (RV8, RV9, RV13).** They are recorded
below and in `review/REVIEW-2.md`, and returned for human review; the boundary has not been changed.
The tables below state what was tested and now say where the review showed a guarantee does not hold.

## The boundary as tested

| Element                                                                         | What it does                                                                                                                                                                                                                                                      | Test                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An owning role that cannot log in (`gov_owner`)                                 | Owns every table and function. Only an owner can disable a trigger or alter a table                                                                                                                                                                               | `privilege.test.ts`: the owner cannot log in (28000); `alter table ... disable trigger` refused (42501)                                                                                                             |
| No table privilege for any other role                                           | No `INSERT`, `UPDATE` or `DELETE` on any table, so no reservation, start, status or objection can be written, moved or removed except by the owner's functions                                                                                                    | every table, every statement, as venture management: 42501; catalog audit: no grant to anyone but the owner                                                                                                         |
| One protected operation, `gov.start_venture`                                    | A `SECURITY DEFINER` function: locks the canonical opportunity and works it out again, share-locks what the checks read, checks in separate statements, checks the deadline by the clock with a margin, reserves under the pool row's lock, and records the start | the protocol tests, the attacks below                                                                                                                                                                               |
| A reservation and its start are one row (`gov.starts`)                          | Neither can exist without the other; `amount > 0`, `pool` not null                                                                                                                                                                                                | R5: A1, A2, A3, A6 refused                                                                                                                                                                                          |
| No deferred check                                                               | `SET CONSTRAINTS` has nothing to change                                                                                                                                                                                                                           | `SET CONSTRAINTS ALL IMMEDIATE`, then a start under an objection: refused                                                                                                                                           |
| `search_path` pinned to `pg_catalog, gov, pg_temp`, every name schema-qualified | A caller's object (a temporary table, a function in its own schema) cannot stand in for the service's                                                                                                                                                             | a temporary `objections` table, granted to `PUBLIC`, with `search_path = pg_temp, gov`: the reference refuses; an unpinned copy (`gov.start_venture_unsafe`) is exploited and starts the venture (negative control) |
| `EXECUTE` revoked from `PUBLIC`, granted per role                               | Functions are executable by `PUBLIC` by default in PostgreSQL; here nothing is                                                                                                                                                                                    | catalog audit; venture management cannot call `start_venture`, `lock_canonical`, `refuse` or `resolve_objection` under architecture B (42501)                                                                       |
| Attribution by `session_user`                                                   | A definer function changes `current_user`, not `session_user`, and a caller cannot set either to a role it is not a member of                                                                                                                                     | an objection records the session's role; `SET ROLE` and `SET SESSION AUTHORIZATION` refused (42501)                                                                                                                 |
| Statement atomicity                                                             | A function call is one statement: if it raises, all it did is undone, whatever the caller then does                                                                                                                                                               | a refused start caught by a savepoint, then `COMMIT`: nothing remains; a successful start inside a savepoint rolled back: nothing remains                                                                           |
| Append-only history                                                             | Objections, resolutions, holds, releases and category changes are rows that are never updated, so every fact keeps the commit that made it (R13)                                                                                                                  | R13 tests; the history check of the concurrent schedules                                                                                                                                                            |

## Two architectures

**Architecture B (recommended).** Venture management has `EXECUTE` on one function only,
`gov.request_start`, which files a request. The execution authority, a database principal of the
service and not of venture management, processes requests with `gov.process_start_request`, in a
transaction of its own, and commits at once. Venture management holds no lock, owns no transaction
in which a start happens, and cannot call the start.

**Architecture A (shown for comparison).** Venture management is granted `gov.start_venture` and
calls it in its own transaction. The caller still cannot separate a reservation from its start, write
a table, or forge attribution. But it owns the commit, and it chooses the transaction's isolation
level: at REPEATABLE READ or SERIALIZABLE the checks read its snapshot and miss what committed after
it (RV1). It can also perform T8 itself (RV13).

## What PostgreSQL 16 guarantees, and what it does not

| #   | Requirement                                                                     | Architecture B                                                                                                                                                                                                                     | Architecture A                                                                                                                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The caller cannot disable mandatory checks                                      | Yes: no check is deferred; no caller owns a table; `session_replication_role` needs `SET` privilege on the parameter, which no caller has. Only while the execution authority runs at READ COMMITTED, which nothing enforces (RV1) | **No** (RV1): the caller begins at REPEATABLE READ or SERIALIZABLE, or sets its own role's default, and an objection, hold or merge committed after its snapshot is missed                                                                                                                                                                                  |
| 2   | The caller cannot reserve capital without a valid start                         | Yes: one row, written by one function                                                                                                                                                                                              | Yes                                                                                                                                                                                                                                                                                                                                                         |
| 3   | The caller cannot create a start without its reservation                        | Yes: one row                                                                                                                                                                                                                       | Yes                                                                                                                                                                                                                                                                                                                                                         |
| 4   | A failed operation leaves no partial committed result                           | Yes: statement atomicity, and the authority's own exception block for the recorded outcome; but an error other than a refusal records no outcome and leaves the request pending (RV13)                                             | Yes                                                                                                                                                                                                                                                                                                                                                         |
| 5   | Savepoints or ordinary SQL do not bypass the protected operation                | Yes, at READ COMMITTED (RV1)                                                                                                                                                                                                       | **No** (RV1): `BEGIN ISOLATION LEVEL REPEATABLE READ` is ordinary SQL                                                                                                                                                                                                                                                                                       |
| 6   | Only authorised principals perform protected transitions                        | Yes: `EXECUTE` per role, nothing to `PUBLIC`; but `gov.merge` has none of T17's conditions, so the reviewer role can merge an active venture or an approved record (RV8)                                                           | Only if venture management counts as authorised, and it performs T8 itself (RV13)                                                                                                                                                                                                                                                                           |
| 7   | Privileged functions cannot be redirected by search paths or object permissions | Yes, with the pinned path and qualified names; shown failing without them                                                                                                                                                          | Yes                                                                                                                                                                                                                                                                                                                                                         |
| —   | The decision and its commit coincide                                            | Yes: the authority commits at once                                                                                                                                                                                                 | **No.** The caller decides when to commit: a start decided before the deadline can become visible after it, and the caller holds the opportunity's lock meanwhile (shown). PostgreSQL 16 cannot stop a session holding its own transaction open; `idle_in_transaction_session_timeout` and `statement_timeout` are settings a session can change for itself |

## Found by the second review, not corrected

- **RV1 (critical).** No protected function checks `transaction_isolation`, and no blocking act updates
  the row it locks, so round 1's mitigation for M6 is gone. At REPEATABLE READ or SERIALIZABLE a
  start commits over an objection, a hold on the opportunity, its submitter or its source, or a merge
  of a record carrying an objection, committed after the snapshot. Shown under both architectures;
  under B only the execution authority's own setting can cause it, and venture management cannot
  change that setting (42501).
- **RV8.** `gov.merge` has none of T17's conditions: an active venture merged into an approved record
  gives two starts for one canonical identity, and an approved record merged into one under review
  can no longer be started under either identifier.
- **RV9.** The history check reads `merged_into` as it is now (a false negative and a false positive
  shown); `gov.members` and two of the check's clauses are not covered by any test.
- **RV13.** Under A venture management performs T8; an error other than a refusal in
  `gov.process_start_request` records no outcome.

What no database boundary gives:

- **A superuser, or anyone who can act as the owning role, can do anything**: disable triggers, write
  rows, change grants. The boundary is only as strong as the administration of those roles: no login
  for the owner, no one with membership in it, superuser kept out of every application path.
- **The execution authority is trusted.** It runs the checks, but it chooses when to process a
  request and could be wrong. Its own code is inside the trusted control plane.
- **Denial of service is not prevented.** A caller can file many requests; an architecture-A caller
  can hold locks. Rate limits and timeouts are an operational matter.
- **`TEMP` remains granted to `PUBLIC` by default.** The pinned path makes it harmless here;
  revoking it is defence in depth.
- **The model's roles are cluster roles with trust authentication on 127.0.0.1**, for the tests only.
  Production would use real authentication and no shared superuser.

## Implications for the design (not applied)

1. Section 12.8's "venture management opens one transaction ... and then the service is asked to
   record the start" (architecture A) should become: venture management requests; the service's
   execution authority performs the check, the reservation and the start in one protected operation,
   in a transaction it owns, and tells venture management the outcome. The venture is created from
   that outcome, not in the same transaction.
2. Section 12.9 should name the roles and their privileges: an owning role that cannot log in; no table
   privilege for any application role; `EXECUTE` per role on narrow functions; a pinned `search_path`;
   no deferred checks for anything a caller could defer.
3. The ledger's pool rows, the reservation and the start are then written by one principal, which is
   the boundary decision 1 needs.
4. Every protected operation would also have to refuse unless the transaction is at READ COMMITTED
   (the reviewer's proposed remedy for RV1), and merges would need T17's conditions (RV8). Recorded
   for the supervisor's decision; not applied to the model.
