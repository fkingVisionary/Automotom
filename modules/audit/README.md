# @ecosystem/audit

Append-only audit records for the control plane (P0-009): who did what to which resource, with what outcome, under which request.

- **`recordAudit(executor, entry)`** writes one record. It is called inside the transaction that makes the change it records, so the record exists exactly when the change does.
- **`listAuditRecords(database, query)`** returns a page, newest first.

## What it guarantees

The table `audit_logs` (migrations `0002`, `0003`) is append-only. The guard `enforce_append_only()` refuses `UPDATE`, `DELETE` and `TRUNCATE` with SQLSTATE `23001`.

Check constraints enforce the fields:

- **The actor.** A `user` record carries the user's id; `anonymous` and `system` records carry none.
- **The names.** Actions are dotted lower-case names, such as `agent.created`, and resource types are lower-case.
- **The metadata** is an object of at most 4 KB.

## Rules for writers

- **Metadata holds only identifiers and fixed codes:** never a secret, a password, a token or an email address.
- **The correlation id** is the API request id, so a record can be traced to its request's log lines.
