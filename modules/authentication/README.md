# @ecosystem/authentication

Supervisor authentication for the trusted control plane (P0-006). It establishes **who** a principal is: password verification, server-side sessions, sign-in throttling and the account commands. What a principal may do is decided separately, by [`@ecosystem/authorization`](../authorization/README.md); this module never makes access decisions.

## Passwords

- **Hashing:** scrypt from `node:crypto`, with OWASP's lower-memory minimum (N=2^15, r=8, p=3: 32 MiB and about 0.3 s per hash). Each hash has a random 16-byte salt and is compared in constant time.
- **Stored form:** `$scrypt$ln=15,r=8,p=3$<salt>$<key>`. A check constraint on `users.password_hash` enforces it, so the database refuses a plaintext password even if code tried to store one.
- **Parameters:** stored hashes with parameters outside fixed bounds are refused, never computed. A hash made with outdated parameters is upgraded when its owner next signs in.
- **Concurrency:** at most 2 hashes are computed at once and 32 wait; beyond that, sign-in answers "retry shortly". This bounds the memory and CPU a flood of attempts can take.
- **Policy** (NIST SP 800-63B): 15 to 128 characters, with no composition rules. Characters are counted as user-perceived characters after Unicode NFKC normalisation, which is also the form that is hashed.

## Sessions

- **Token:** 32 random bytes (base64url), held only by the client, in an HttpOnly cookie the API sets. The `sessions` table stores its SHA-256 hash, so a copy of the table cannot be used to sign in.
- **Expiry:** sessions end after 30 minutes without use or 12 hours after sign-in, whichever comes first. Expiry is decided by the database clock in the same statement that finds the session, so it holds across API processes. Each use restarts the idle timeout.
- **Revocation:** sessions end when the user signs out (`signed-out`) or signs out everywhere (`signed-out-everywhere`), when the same browser signs in again (`replaced`), and when the password is set (`password-changed`). A disabled user's sessions stop working at once. Revoked and expired rows are kept as a record; a retention task should remove them later.
- **CSRF token:** `csrfTokenFor(sessionToken)` is HMAC-SHA256 keyed with the session token, so it needs no storage and cannot be computed without the session token. The API sends it in responses, and requires it back on unsafe requests.
- **MFA-ready:** each session records its `authentication_methods` (today always `["password"]`). A second factor becomes another method, checked after the password and before the session is created, and access rules can require it.

## Sign-in

`createAuthenticationService(database).signIn({ email, password, client })` returns one of three results:

- `signed-in`, with the session and its token.
- `invalid-credentials`, the same answer after the same work for a wrong password, an unknown address, a disabled account or an account without a password. Unknown accounts are verified against a placeholder hash, so response times do not reveal which accounts exist.
- `throttled`, with the number of seconds after which to retry.

**Throttling** (`login_attempt_counters`, fixed 15-minute windows, no extra infrastructure). Every attempt is counted first, atomically, then checked, so concurrent attempts cannot slip past a limit. Keys are SHA-256 hashes, so the table holds no addresses. Three limits apply:

| Counter        | Limit | Purpose                                                                        |
| -------------- | ----- | ------------------------------------------------------------------------------ |
| account-client | 5     | Slows password guessing; starts again after a successful sign-in.              |
| client         | 20    | Stops one source spraying many accounts.                                       |
| account        | 50    | Bounds a distributed attack on one account, while the owner can still sign in. |

A determined distributed attacker can keep one account at its limit, locking its owner out for up to 15 minutes at a time. This trade-off is documented in STATUS for review.

## Commands

The first supervisor is created from the command line, since there is no one to sign in yet. Both commands read the password from standard input: hidden and asked twice on a terminal, or the first line when piped. Passwords are never accepted as arguments or environment variables, which leak into shell history and process listings.

```sh
pnpm auth:create-supervisor --email ada@example.com --name "Ada Lovelace"
pnpm auth:set-password --email ada@example.com   # also ends every session of the account
```

They need `NODE_ENV` and `DATABASE_URL` (read from `.env` in development) and a migrated database. They exit 1 with a safe message on any failure.

## Limits

- Email addresses are ASCII only, where JavaScript's and PostgreSQL's lower-casing agree; internationalised addresses would need a migration.
- There is no self-service password reset or account management over HTTP yet; operators use the commands.
