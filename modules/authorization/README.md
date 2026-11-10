# @ecosystem/authorization

Access decisions for the control plane (P0-006): what an **authenticated principal** may do. It is deliberately separate from [`@ecosystem/authentication`](../authentication/README.md), which establishes who the principal is. Decisions here see only a `Principal` (user id and role), never passwords, session tokens or how a session was established, and the module has no database or I/O.

## Model

- **Roles** come from `USER_ROLES` in `@ecosystem/contracts`. Today there is one, `supervisor`, the platform's highest authority (`docs/SECURITY.md`). The database's check constraint on `users.role` is generated from the same list.
- **Access rules** are declared by every route:
  - `PUBLIC`: anyone. Only for health checks and signing in.
  - `AUTHENTICATED`: any signed-in user, whatever their role (their own account and sessions).
  - `requireRole(...roles)`: signed-in users holding one of the roles. `requireRole()` admits no one.
- **`authorize(principal, rule)`** returns `{ allowed: true }` or `{ allowed: false, reason }`, where `reason` is `unauthenticated` (401: sign in) or `forbidden` (403: signed in, not allowed). Anything not explicitly allowed is denied, including malformed rules.

The API refuses to register a route without a valid rule (`isAccessRule`), so nothing becomes reachable by omission.

## Extending

- **Permissions:** when roles stop being enough (Phase 2's granular permissions), add a rule kind such as `{ kind: "permission", permission }` with a role-to-permission table here. Routes keep declaring rules; the decision stays in one place.
- **MFA:** sessions record their `authenticationMethods`. A rule can then require a multi-factor method, for example for treasury approvals, by adding those methods to `Principal`.
- **Agents** are not principals yet. When they become principals (through authenticated contracts and the tool gateway), they need their own principal kind, and no rule may let an agent change its own permissions or approve its own actions (`docs/SECURITY.md`).
