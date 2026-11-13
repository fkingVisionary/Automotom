# The privilege boundary of the start of a venture

R4 and R5 (the first review of this model) showed that the design at `471f0b3` lets the owner of the
start's transaction, venture management, defeat the checks that govern it with ordinary SQL. The
second review found that the boundary built in round 2 was correct only at READ COMMITTED, which it
did not enforce (RV1), that its merge had none of T17's conditions (RV8), that its history check read
merges as they are now (RV9), and that venture management could perform T8 and some errors left a
request without an outcome (RV13). The human supervisor's decision is that venture management must not
control or disable the enforcement boundary.

This file states what the tests in `test/postgres/` show about the boundary in
`src/postgres/boundary.ts`, and where they show nothing. It is a reference for the design; nothing
here is implemented in production. **Architecture B is a candidate, not an adopted architecture**: it
needs the human supervisor's approval, as a change to sections 12.8 and 12.9. A passing test shows that
an attack failed on PostgreSQL 16 in the configuration tested; it is not a proof that no attack exists.

## The boundary as tested

| Element                                                                                                                | What it does                                                                                                                                                                                                             | Shown by                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An owning role that cannot log in (`gov_owner`)                                                                        | Owns every table and function. Only an owner can disable a trigger or alter a table                                                                                                                                      | `privilege.test.ts`: the owner cannot log in (28000); `alter table ... disable trigger` 42501                                                                         |
| No table privilege for any other role                                                                                  | No row can be read, written, moved or removed except by the owner's functions                                                                                                                                            | every table, INSERT, UPDATE and DELETE as venture management: 42501; the list of tables tested is checked against the catalog; catalog audit: no grant to anyone else |
| Entry points: `SECURITY DEFINER`, `search_path` pinned to `pg_catalog, gov, pg_temp`, every name qualified             | A caller's object cannot stand in for the service's                                                                                                                                                                      | a temporary `objections` table with `search_path = pg_temp, gov`: refused for the objection; an unpinned copy is exploited (negative control); catalog audit          |
| `EXECUTE` per role, from one table of entry points (`ENTRY_POINTS`); nothing to `PUBLIC`; internal functions to nobody | Each role reaches only the operations it is given                                                                                                                                                                        | venture management under B: every protected or internal function 42501; the isolation test covers every entry point and fails if one is added without a case          |
| READ COMMITTED, enforced (RV1)                                                                                         | Every entry point refuses, as its first statement, unless its transaction runs at READ COMMITTED                                                                                                                         | `isolation.test.ts` (below)                                                                                                                                           |
| `lock_version`, the second line of defence (12.9 step 2)                                                               | Every act that takes a row's lock to write raises its `lock_version`: objections and resolutions on the opportunity, holds on their subject (opportunity, agent, source), categories, both records of a merge, the start | `isolation.test.ts`, with a test-only install that leaves the check out: 40001 instead of a start                                                                     |
| A reservation and its start are one row (`gov.starts`), one of each kind per opportunity                               | Neither can exist without the other                                                                                                                                                                                      | R5: A1, A2, A3, A5, A6 refused (42501); the reviewer's T8-then-T11 sequence now starts once of each kind                                                              |
| T11 and T8 as separate entry points (RV13)                                                                             | Venture management can reach T11 only under A, and nothing under B                                                                                                                                                       | `requests.test.ts`: `start_venture('O8', 'T8')` no longer exists (42883); `start_investigation` 42501 under both                                                      |
| Every processed request ends with an outcome (RV13)                                                                    | Refusals and other errors are recorded; the start's work is undone by the exception block's subtransaction                                                                                                               | `requests.test.ts`: a lock timeout recorded as `error: 55P03`; a stricter level without the check recorded as `error: 40001`                                          |
| Merges follow T17 (RV8)                                                                                                | Both records open in T17's states; no hold, approval or open investigation; the first discovered continues; a reviewer who is a party to neither, or the human supervisor; OD-32 as an install option                    | `merge.test.ts` (below)                                                                                                                                               |
| Merge events (RV9)                                                                                                     | Each merge is an append-only event naming the objections the continuing record inherits and those it retains                                                                                                             | `merge.test.ts`; the schedules check one event per merged record                                                                                                      |
| Holds (12.5)                                                                                                           | An agent's hold is provisional, the human supervisor's confirmed; confirming is the human supervisor's alone; an agent withdraws only its own provisional hold                                                           | `holds.test.ts`                                                                                                                                                       |
| Append-only history, read at the commit that made each fact (R13, RV9)                                                 | Objections, resolutions, holds, releases, category events and merges are rows that are never updated                                                                                                                     | `history-check.test.ts`, tests of the check itself, and the schedules                                                                                                 |
| Attribution by `session_user`                                                                                          | A definer function changes `current_user`, not `session_user`                                                                                                                                                            | an objection records the session's role; `SET ROLE` and `SET SESSION AUTHORIZATION` refused (42501)                                                                   |

## Isolation (RV1)

PostgreSQL does not let a function change the isolation level of the transaction it runs in: once the
transaction has run a statement, `SET TRANSACTION ISOLATION LEVEL` and `set_config` both fail with 25001. So the boundary cannot _choose_ READ COMMITTED for its caller. What it can do, and does, is read
the level its transaction runs at and refuse at any other, before it reads anything.

| What was tried (independent connections, real roles)                                                                                                                                | Result                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every entry point, by a role granted it, at REPEATABLE READ, SERIALIZABLE and READ UNCOMMITTED                                                                                      | `P0010 refused: isolation`; nothing changed (every table compared before and after)                                                                             |
| Every entry point at READ COMMITTED                                                                                                                                                 | past the check (some then refuse for their own reasons)                                                                                                         |
| Venture management (A), the reviewer's attack, with the level set by `BEGIN ISOLATION LEVEL`, `SET TRANSACTION`, `SET SESSION CHARACTERISTICS`, `SET default_transaction_isolation` | `refused: isolation`; no start; the history check reports nothing                                                                                               |
| `ALTER ROLE venture_mgmt SET default_transaction_isolation` by venture management itself (the reviewer's persistent bypass)                                                         | PostgreSQL allows it; every later session's start is `refused: isolation`                                                                                       |
| A change of level after the first statement, with `SET TRANSACTION` or `set_config`, either way                                                                                     | 25001 from PostgreSQL                                                                                                                                           |
| Venture management, the supervisor, the agents and the reviewer: `ALTER ROLE exec_authority`, `ALTER DATABASE`, `ALTER ROLE ALL`, `SET ROLE exec_authority`                         | 42501                                                                                                                                                           |
| The administrator gives the execution authority REPEATABLE READ as its role default                                                                                                 | the authority refuses before it reads the request (`refused: isolation`); nothing recorded; the request stays pending, and is started once the default is reset |
| At READ COMMITTED, an objection, or a hold on the opportunity, on its submitter or on its evidence's source, committed while the start waits for its lock                           | A: `refused: objection` or `refused: hold`; B: the same, recorded as the outcome                                                                                |
| A merge naming the approved record while its start is being decided                                                                                                                 | waits for the start's lock, then `refused: status` (T17)                                                                                                        |
| Test-only install without the check: the same attacks at REPEATABLE READ and SERIALIZABLE                                                                                           | A: 40001 for an objection and for each kind of hold; B: recorded `error: 40001`; control at READ COMMITTED: `refused: objection`                                |

The check is the guarantee; `lock_version` is the second line the design asks for, and is shown only
for the acts the boundary has. It covers a stale view only where the act that made it stale updated a
row the start locks; an act the boundary does not model, or a future act that forgets to raise the
version, would not be covered by it. The verifier has a mutation for each version raise.

## Merges (RV8)

| What was tried                                                                                                                                      | Result                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two open records, a reviewer who is a party to neither, named either way round                                                                      | `merged`; the first discovered continues; the event lists the inherited and retained objections                                                                                  |
| Either record approved for investigation or execution, an active venture, rejected, expired, completed or merged; by the reviewer or the supervisor | `refused: status`, nothing changed                                                                                                                                               |
| An approval in force on either record                                                                                                               | `refused: approved-proposal`; once withdrawn, merged                                                                                                                             |
| A hold on either record, on a source of its evidence or on a submitter                                                                              | `refused: hold`; once released, merged                                                                                                                                           |
| The reviewer, or a relative of it, contributed to either record (submission, evidence, objection)                                                   | `refused: party`, with relatedness per OD-11 option: its parent under all three, its sibling under (b) and (c), an unrelated agent on its model under (c) only                   |
| The execution authority, venture management, the agents                                                                                             | no `EXECUTE` (42501); a role given `EXECUTE` but without the review permission: `refused: not-permitted`                                                                         |
| OD-32 (b): a reviewer's merge                                                                                                                       | a proposal; nothing merged until the supervisor confirms; the confirmation checks T17 again (a hold placed meanwhile: `refused: hold`); a second confirmation `refused: decided` |
| The reviewer's attacks: a running venture merged into an approved duplicate; an approved record merged into one under review                        | `refused: status`; one start per canonical record; the approval can still be acted on                                                                                            |
| Overlapping merges from two sessions, six rounds                                                                                                    | no cycle; every record resolves; one event per merged record; the first discovered always continues                                                                              |

The boundary computes rule 4 for a merge only as far as its records go: holds, approvals and parties.
It has no dissents, so the comparison of section 10.9 for a merge that would make a dissent stop
counting is not in it; that is in the governance model.

## What the execution authority controls, and what venture management cannot do

These are the requirements of the round-3 authorisation, section 10, under architecture B.

| The execution authority controls | Shown by                                                                                                                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transaction isolation            | its calls refuse at any level but READ COMMITTED, including when its own role default is changed; it cannot set the level for itself (PostgreSQL), only refuse                                                            |
| Required locks                   | the canonical record locked and worked out again; both records of a merge in order of identifier; shared locks on sources, agents and the category chain; the concurrency tests                                           |
| Governance validation            | status, standing objections, holds of three kinds, categories with their parents, the approval: each refusal asserted with its reason, and the state compared before and after                                            |
| Decision-time checks             | the deadline checked by the clock after the locks (R4 test)                                                                                                                                                               |
| Budget reservation               | the pool row under its lock, never below zero; competing starts never exceed the pool                                                                                                                                     |
| Execution eligibility            | status and approval, checked in the same statement as the reservation                                                                                                                                                     |
| Start recording                  | one row for the reservation and the start; every start decided by the execution authority (schedules)                                                                                                                     |
| Commit or rollback               | **not enforceable by the database**: the authority commits its own transaction. Shown only that it commits promptly in the test (under 750 ms between decision and commit), where under A the caller held it for a second |

| Venture management cannot                                  | Shown by                                                                                                                                                                                                                                |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Change the required isolation level                        | it can change its own (PostgreSQL allows a role to set its own defaults), and every entry point then refuses; it cannot change the authority's or the database's (42501)                                                                |
| Disable mandatory checks                                   | no check is deferred; `SET CONSTRAINTS ALL IMMEDIATE` changes nothing; `session_replication_role` and `ALTER TABLE ... DISABLE TRIGGER` 42501                                                                                           |
| Write directly to protected state                          | INSERT, UPDATE, DELETE on every table 42501                                                                                                                                                                                             |
| Reserve funds independently                                | no privilege on `gov.pools` or `gov.starts` (R5 attacks)                                                                                                                                                                                |
| Create a start independently                               | the same                                                                                                                                                                                                                                |
| Invoke an alternative operation that bypasses the boundary | under B, `start_venture`, `start_investigation`, `do_start`, `process_start_request`, `lock_canonical`, `require_read_committed`, `merge`, `approve_execution` 42501; under A it has `start_venture` (T11) and nothing else that starts |

## Architecture A against architecture B

|                                  | A: venture management calls the start                                                                                                                                 | B: the execution authority processes a request                                                                                                   |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Who decides, who commits         | venture management                                                                                                                                                    | the execution authority                                                                                                                          |
| Isolation                        | enforced per call                                                                                                                                                     | enforced per call, including against the authority's own defaults                                                                                |
| Checks, reservation, attribution | hold; shown                                                                                                                                                           | hold; shown                                                                                                                                      |
| T8                               | not reachable                                                                                                                                                         | not reachable                                                                                                                                    |
| Commit after the decision        | **the caller can delay it**: a start decided before the deadline became visible after it, and the caller held the opportunity's lock for a second (shown)             | the authority commits at once (shown); a delay would be the authority's own fault                                                                |
| Failure modes                    | commit after the deadline; locks held, so objections and holds on the opportunity wait (a denial of service by the caller); the caller decides which outcome it keeps | requests pending while the authority is misconfigured (shown) or after a statement timeout (shown: 57014, nothing recorded); a flood of requests |
| Residual risks                   | everything under "What no database boundary gives"                                                                                                                    | the same, and the authority's own code is trusted                                                                                                |
| Fit with the decision            | venture management controls the commit of the protected transaction, which the decision rules out                                                                     | venture management controls nothing in the protected transaction                                                                                 |

## What no database boundary gives

- **A superuser, or anyone who can act as the owning role, can do anything**: disable triggers, write
  rows, change grants or settings. The boundary is only as strong as the administration of those roles:
  no login for the owner, no member of it, superuser kept out of every application path. That is an
  infrastructure threat outside this model.
- **The execution authority is trusted.** It runs the checks, but it chooses when to process a
  request and when to commit, and its code is inside the trusted control plane. The administrator can
  misconfigure it; the boundary then refuses rather than decide on a stale view, but requests wait.
- **A statement timeout cancels the authority's whole call**, so the outcome cannot be recorded in that
  call; the request stays pending, with nothing reserved, until it is processed again.
- **Denial of service is not prevented**: requests can be filed in numbers, and under A a caller can
  hold locks. Rate limits and timeouts are an operational matter.
- **The boundary models what the start needs**: challenges and holds as objections, approvals, merges,
  categories, pools. It has no dissents, no rule-4 comparison beyond the merge's own conditions, no
  reversal of a merge, and no proposal for an agent's release of another agent's hold (refused). It
  does not check rule 2 for who may raise an objection or place a hold: the roles that may are
  granted the function, and the governance model holds the finer rules.
- **OD-11 and OD-32 stay open**: both are install options, every option is tested, and none is chosen.
- **`TEMP` remains granted to `PUBLIC` by default.** The pinned path makes it harmless here; revoking it
  is defence in depth.
- **The roles are cluster roles with trust authentication on 127.0.0.1**, for the tests only.
  Production would use real authentication and no shared superuser.

## Implications for the design (not applied)

1. Section 12.8: venture management requests; the service's execution authority performs the check,
   the reservation and the start in one protected operation, in a transaction it owns, and tells
   venture management the outcome (architecture B), subject to the human supervisor's approval.
2. Section 12.9 point 2 already requires READ COMMITTED and refusal at any other level; the boundary
   shows how: every entry point reads its transaction's level first. The second line of defence must
   cover the rows of agents and sources as well as opportunities.
3. Section 12.9 should name the roles and their privileges: an owning role that cannot log in; no table
   privilege for any application role; `EXECUTE` per role on narrow functions; a pinned
   `search_path`; T8 and T11 as separate operations.
4. T17's conditions belong in the operation that merges, with the merge recorded as an event that
   names the objections it passes on.
5. Every request ends with a recorded outcome, except where the authority's own statement is
   cancelled.
