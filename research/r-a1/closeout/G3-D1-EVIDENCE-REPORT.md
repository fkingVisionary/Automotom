# G3: D1 evidence report

Prepared on 2026-11-27 for the owner's review, and approved by the owner for commit the same day (STATUS session 21). **O1 remains withheld.** It gathers the evidence E1 to E8 of `research/r-a1/closeout/G3-BLOCKER-RESOLUTION.md` §2.6 for decision D1. It authorises nothing, and decides none of D2, D7, D8, D9 or D10.

**The result.** No item of E1 to E8 is satisfied, and none has failed. All eight are **unresolved**.

- **What decides them is out of reach here.** It is the account's plan, the ruleset editor, ruleset pages and App installation settings. This session's tools cannot read any of them, and the task forbids the actions that would show them.
- **The plan assigns these items to the owner.** §2.6 says "Each item is to be gathered by the owner". This report supplies what an agent can reach, and states exactly what is left.

**What was established by observation:**

- the repository is owned by a personal account (owner type `User`), and is private;
- its only collaborator is the owner, with role `admin`;
- it has no tags, and none of its three branches is protected;
- this container holds a GitHub credential whose identity has the admin role on the repository.

## 1. Scope and method

**The state, verified at the start and again at 03:32 UTC:**

- the tree is clean;
- HEAD and `origin/ccr-65bf8c16-hm49n3` are both `e6c9c08e9b161ebfc8ca39f37e8faf59a4ef3db0`;
- the reference-model branch is at `ea890c60112a73f505b42d48f44f0050b105df0a`.

**Three kinds of statement are kept apart throughout:**

- **Observed** means read in this session, on 2026-11-27, from this repository or account, through a tool named in §2.
- **Documented** means stated in GitHub's public documentation or pricing, read on 2026-11-27 (§3). It describes GitHub in general, not this account. Nothing documented is counted as verified for this repository.
- **Unverified for this account** means a capability of this account or repository that neither observation nor documentation establishes. The subject of every item E1 to E8 is one, which is why each is unresolved (§4).

**What was used, all read-only:**

- **The session's GitHub tools:** `get_me`, `list_repository_collaborators`, `list_branches`, `list_tags` and `get_teams`.
- **The session's `list_repos` tool.**
- **Two search requests through `gh`,** with response headers: `search/repositories` and `search/users`. This session's rules allow `gh` only for search.
- **Read-only git:** `status`, `rev-parse`, `ls-remote` and `remote get-url`, plus `config --list --name-only`, which prints key names only and no values.
- **This environment's documentation page on GitHub access.**
- **Three fetches of public GitHub pages,** made by a fetch agent that returned verbatim quotes. Their prompts held no repository, account or personal detail.

**What did not happen:**

- no setting, ruleset, credential, token, permission or account changed;
- no repository was created or transferred, and no organization was created;
- no push, commit or atomicity test;
- no code, test, guard, proposal, STATUS or CLAUDE.md change;
- no research workload, replay, frozen code, Python research tool or HSD-4 work;
- `GET /user`, `GET /repos/{owner}/{repo}/rulesets` and every other non-search REST endpoint were not called, because this session confines `gh` to search;
- no credential value was read or printed.

## 2. Observed in this repository and account

| #    | Observation                                                                                                                                                                                                                                                                | Source and method                                                           | Time (UTC)       |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------- |
| OB1  | The account `fkingVisionary` is `"type": "User"`, `"site_admin": false`                                                                                                                                                                                                    | `gh api -X GET search/users -f q='user:fkingVisionary'`                     | 2026-11-27 03:28 |
| OB2  | The repository is `"private": true`, `"visibility": "private"`, owner `"type": "User"`, default branch `main`, not archived                                                                                                                                                | `gh api -i -X GET search/repositories -f q='repo:fkingVisionary/Automotom'` | 03:28            |
| OB3  | The authenticated identity's permissions on the repository: `admin`, `maintain`, `push`, `triage` and `pull` all `true`                                                                                                                                                    | the same response, `items[0].permissions`                                   | 03:28            |
| OB4  | Response headers: `X-Oauth-Scopes:` empty; `X-Accepted-Oauth-Scopes:` empty; `X-Accepted-Github-Permissions: allows_permissionless_access=true`                                                                                                                            | the same response's headers, filtered to these names                        | 03:28            |
| OB5  | The session's GitHub tools authenticate as login `fkingVisionary`. The profile they return has `login`, `id`, `profile_url`, `avatar_url` and `details` (public repos, gists, followers, following, created and updated times). It has **no plan field** and no type field | `get_me`                                                                    | before 03:28     |
| OB6  | One collaborator, `fkingVisionary`, `role_name` `admin` (affiliation `all`)                                                                                                                                                                                                | `list_repository_collaborators`                                             | before 03:28     |
| OB7  | Team memberships: `null`                                                                                                                                                                                                                                                   | `get_teams`                                                                 | before 03:28     |
| OB8  | Three branches, each `"protected": false`: `main` at `a0dda88`, `ccr-65bf8c16-hm49n3` at `e6c9c08` and `ccr-65bf8c16-hm49n3-reference-model` at `ea890c6`                                                                                                                  | `list_branches`                                                             | before 03:28     |
| OB9  | No tags: `list_tags` returns `[]`, and `git ls-remote --tags origin` prints 0 lines. The remote holds only the three branch refs                                                                                                                                           | `list_tags`; `git ls-remote --refs origin`                                  | 03:28            |
| OB10 | Origin is `https://github.com/fkingVisionary/Automotom`. `git ls-remote --get-url https://github.com/fkingVisionary/Automotom.git` prints the canonical constant unchanged                                                                                                 | `git remote get-url origin`; `git ls-remote --get-url`                      | 03:32            |
| OB11 | The git configuration's key names include no `credential.helper` and no `http.*.extraheader`. Present are `credential.interactive`, `http.proxyauthmethod` and one `url.https://github.com/.insteadof`                                                                     | `git config --list --name-only`; values not read                            | 03:28            |
| OB12 | The session's tools give no way to read rulesets, repository settings, billing, or App installations and their permissions. This environment's GitHub-access documentation states no App permissions. It says the integration is the Claude GitHub App                     | the session's tool list; `read_documentation` (topic `github.access`)       | before 03:28     |

**What these observations do and do not show:**

- **OB1 and OB2 settle ownership.** The repository belongs to a personal account, not an organization.
- **OB3 is the identity's repository role,** not a token's or an App's granted permission set. Search returns a private repository with a `permissions` object only to an authenticated requester with access. With OB6 and the single-owner rule (DOC8), that identity is the owner. This is an inference from observed and documented facts, and is marked as one.
- **OB4.** Empty OAuth scopes fit a GitHub App or fine-grained token better than a scoped classic token. The kind of token is **not established**, and the header does not show an App's permissions.
- **OB7.** `null` may reflect the token's reach as well as membership. It is not used as evidence. OB1 and OB2 settle ownership.
- **OB8.** None of the pages read says whether a branch's `protected` flag reflects rulesets. It is not used as evidence about tag rulesets.
- **The `gh` credential and the session's GitHub tools** may not be the same credential. Both act as an identity with the owner's role, by OB3 and OB5.

## 3. Documented GitHub behaviour (read 2026-11-27; not observed here)

Quotes are verbatim, as the fetch agent returned them. Items marked **summary only** came from a truncated page: the agent reported them from a summary, not the page text, and they are unverified.

| #     | Page (URL)                                                                                                         | Statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DOC1  | github.com/pricing                                                                                                 | The "Repository rules" row: Free "Public repositories", Team "Included", Enterprise "Included". **There is no Pro column.** No row is named "Rulesets", "Protected branches" or "Tag protection"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| DOC2  | docs.github.com/en/get-started/learning-about-github/githubs-plans                                                 | **GitHub Pro**, under "Advanced tools and insights in private repositories:", lists "Protected branches". Rulesets and repository rules are not named.<br>**GitHub Free for personal accounts** names none of them.<br>**GitHub Enterprise:** "Additional features such as internal repositories and repository rules."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| DOC3  | …/managing-rulesets/about-rulesets                                                                                 | "for customers on GitHub Team and GitHub Enterprise plans".<br>"Anyone with read access to a repository can view its active rulesets."<br>Bypass "can be users with a certain role, such as repository administrator, or it can be specific teams or GitHub Apps."<br>"if multiple rulesets target the same branch or tag in a repository, the rules in each of these rulesets are aggregated"; "the most restrictive version of the rule applies"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| DOC4  | …/managing-rulesets/creating-rulesets-for-a-repository                                                             | **Organizations:** "For customers on GitHub Team and GitHub Enterprise plans you can also create rulesets for repositories in an organization."<br>**Tags:** "To create a ruleset targeting tags, click **New tag ruleset**."<br>**Bypass:** "The following are eligible for bypass access:" "Repository admins, organization owners, and enterprise owners"; "The maintain or write role, or custom repository roles based on the write role"; "Teams, excluding secret teams."; "GitHub Apps"; "Dependabot." The modes are "Always allow" and "For pull requests only".<br>**Patterns:** "You can use `fnmatch` syntax to include or exclude branches or tags based on a pattern"; "the `*` wildcard does not match directory separators (`/`)"; "You can include any number of slashes after `qa` with `qa/**/*`".<br>**Not stated:** any restriction of bypass lists to organizations, and any account-type or visibility condition for branch and tag rulesets |
| DOC5  | …/managing-rulesets/available-rules-for-rulesets                                                                   | **Restrict creations:** "only users with bypass permissions can create branches or tags whose name matches the pattern you specify."<br>**Restrict updates:** "only users with bypass permissions can push to branches or tags whose name matches …"<br>**Restrict deletions:** "only users with bypass permissions can delete branches or tags whose name matches …"<br>**Block force pushes:** "You can prevent users from force pushing to the targeted branches or tags."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| DOC6  | …/managing-rulesets/managing-rulesets-for-a-repository                                                             | "You can edit a ruleset to change parts of the ruleset, such as the name, bypass permissions, or rules"; "enable or temporarily disable a ruleset".<br>Deleting a ruleset, and importing one from JSON, are described.<br>**Not stated:** who may edit, disable or delete; ruleset history                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| DOC7  | docs.github.com/en/rest/repos/rules                                                                                | **Values:** `target`: `branch`, `tag`, `push`. `enforcement`: `disabled`, `active`, `evaluate`, with "(evaluate is only available with GitHub Enterprise)". `actor_type`: `Integration`, `OrganizationAdmin`, `RepositoryRole`, `Team`, `DeployKey`, `User`. `bypass_mode`: `always`, `pull_request`, `exempt`.<br>**Notes:** "OrganizationAdmin is not applicable for personal repositories."; "When bypass_mode is exempt, rules will not be run for that actor and a bypass audit entry will not be created."<br>**Rules:** creation: "Only allow users with bypass permission to create matching refs"; update: "… to update matching refs"; deletion: "… to delete matching refs"; non_fast_forward: "Prevent users with push access from force pushing to refs".<br>**History:** the endpoints are listed, with no plan stated. The permission text for each endpoint was in the unread part                                                                  |
| DOC8  | …/permission-levels-for-a-personal-account-repository                                                              | "Repositories owned by personal accounts have a single owner who has full control of the repository."<br>"In a private repository, repository owners can only grant write access to collaborators."<br>A tip suggests transferring to an organization "If you require more granular access"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| DOC9  | …/managing-protected-branches/about-protected-branches                                                             | "Actors may only be added to bypass lists when the repository belongs to an organization." This is for branch protection rules, not rulesets                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| DOC10 | docs.github.com/en/rest/users/users                                                                                | `GET /user`: the response schema includes `plan` with a required `name`.<br>"OAuth app tokens and personal access tokens (classic) need the read:user scope, or the broader user scope, for this endpoint to return the private user response."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| DOC11 | docs.github.com/en/rest/authentication/permissions-required-for-github-apps, and the fine-grained token equivalent | **Summary only:** creating, updating and deleting a repository ruleset, and its history endpoints, need the "Administration" repository permission (write). Listing and getting rulesets sit under "Metadata"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| DOC12 | …/managing-tag-protection-rules                                                                                    | HTTP 404, no redirect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

## 4. E1 to E8

The requirement column is the plan's §2.6, verbatim.

### E1. "The account's current plan"

- **How (§2.6):** "Settings, Billing and plans; or `GET /user` (`plan.name`) with the owner's token".
- **Evidence obtained:**
  - the account is a personal account (OB1);
  - the session's user profile has no plan field (OB5).
- **Source and verification:** `get_me`; `search/users` through `gh`.
- **Gaps and limitations:**
  - **No tool here returns the plan.** `get_me` omits it, `GET /user` was not called because this session confines `gh` to search, and no search endpoint returns a plan.
  - **The plan is visible to the owner** in Settings, Billing and plans.
  - **GitHub documents** `plan.name` in `GET /user`, returned in the private response to a classic or OAuth token with `read:user` or `user` scope (DOC10).
- **Status: unresolved.**

### E2. "Whether a tag ruleset can be created and set Active for a private repository of this account"

- **How (§2.6):** "the repository's Settings, Rules, Rulesets, "New ruleset", "New tag ruleset". Record any upgrade prompt verbatim".
- **Evidence obtained:**
  - **Observed:** nothing on rulesets. No tags exist (OB9), and no branch is protected (OB8), which is not evidence about tag rulesets.
  - **Documented:** rulesets are tied to "GitHub Team and GitHub Enterprise plans" (DOC3, DOC4). Pricing lists repository rules on Free for "Public repositories" only, with no Pro column (DOC1). Pro's feature list names protected branches, not rulesets (DOC2). The REST schema mentions personal repositories in a ruleset note (DOC7).
  - **No document states** whether a private repository of a personal account can have an Active tag ruleset, on Free or on Pro.
- **Source and verification:** the session's tools; DOC1 to DOC4 and DOC7.
- **Gaps and limitations:**
  - the editor is the owner's settings page, which no tool here reaches;
  - creating a ruleset, or a disposable repository to try one on, is forbidden in this task.
- **Status: unresolved.**

### E3. "Whether the bypass list is offered, and whether "Repository admin" can be added"

- **How:** "the same editor".
- **Evidence obtained:**
  - **Observed:** nothing.
  - **Documented:** "Repository admins, organization owners, and enterprise owners" are eligible for bypass, with "Always allow" (DOC4). The REST schema lists `RepositoryRole` and `User` among actor types, and says "OrganizationAdmin is not applicable for personal repositories" (DOC7).
  - **What the documents say about organizations:** the ruleset pages state no organization requirement for bypass lists. The branch-protection page requires an organization for its own bypass lists (DOC9).
- **Source and verification:** DOC4, DOC7, DOC9.
- **Gaps and limitations:** the editor is unreachable here. The documentation does not say whether a personal repository's ruleset offers a bypass list.
- **Status: unresolved.**

### E4. "Whether both targets are accepted, and an exclusion"

- **How:** "the same editor".
- **Evidence obtained:**
  - **Observed:** nothing.
  - **Documented:** `fnmatch` with `File::FNM_PATHNAME`, `*` not matching `/`, and `qa/**/*` matching any depth (DOC4). Targets can include or exclude by pattern (DOC4, DOC7).
  - **No document says** whether the exact name `research-execution`, given with no wildcard, is accepted as a tag target, or how the editor shows it.
- **Source and verification:** DOC4, DOC7.
- **Gaps and limitations:** the editor is unreachable here, and nothing was tried.
- **Status: unresolved.**

### E5. "Whether the four rules are offered for tag rulesets"

- **How:** "the same editor".
- **Evidence obtained:**
  - **Observed:** nothing.
  - **Documented:** Restrict creations, Restrict updates, Restrict deletions and Block force pushes are each described for "branches or tags" (DOC5). The REST rule types `creation`, `update`, `deletion` and `non_fast_forward` exist (DOC7).
- **Source and verification:** DOC5, DOC7.
- **Gaps and limitations:** the editor is unreachable here. What the documentation describes is not what the editor offers on this account's plan.
- **Status: unresolved.**

### E6. "Whether the admin can edit or disable a ruleset, and whether a ruleset history is kept"

- **How:** "the ruleset's page; `GET …/rulesets/{id}/history`".
- **Evidence obtained:**
  - **Observed:** nothing, since no ruleset exists to inspect.
  - **Documented:** rulesets can be edited, including their bypass list and status, disabled, deleted and imported (DOC6). Who may do so is not stated. The UI pages do not mention history. The REST reference lists history endpoints with no plan stated (DOC7), and needing Administration write (DOC11, summary only).
- **Source and verification:** DOC6, DOC7, DOC11.
- **Gaps and limitations:**
  - it needs an existing ruleset, which needs the owner's separate authorization;
  - the history endpoint is not a search endpoint, and was not called.
- **Status: unresolved.**

### E7. "Which token kinds inherit the admin bypass"

- **How:** "§3, step P7": the separately authorised test, with the browser, a classic personal access token, a fine-grained token, the GitHub CLI and a GitHub App user-to-server token.
- **Evidence obtained:**
  - **Not attempted.** The task forbids atomicity testing and disposable repositories, and §3 needs the owner's separate explicit authorization.
  - **Documented:** nothing on which token kinds inherit a role's bypass. The REST schema has an `exempt` bypass mode, which records no audit entry (DOC7).
  - **Observed, as context:** two routes from this container act as the owner's identity with the admin role, namely the session's GitHub tools (OB5) and the `gh` credential (OB3). So the question applies to this environment.
- **Source and verification:** the plan's §3; DOC7; OB3, OB5.
- **Gaps and limitations:** only the §3 test, or a statement from GitHub, can answer it.
- **Status: unresolved.**

### E8. "Whether this environment's integration, or any installed App, holds the administration permission"

- **How:** "the App's installation settings, under the account's Applications settings".
- **Evidence obtained:**
  - **Observed:**
    - the session's GitHub tools act as the owner (OB5);
    - their tool set offers no ruleset or settings operation (OB12);
    - the `gh` credential's identity has the admin role (OB3);
    - its request reported empty OAuth scopes (OB4).
  - **Per this environment's own documentation,** the integration is the Claude GitHub App (OB12).
  - **Documented:** writing rulesets and reading their history need the Administration repository permission (DOC11, summary only).
- **Source and verification:** OB3 to OB5, OB12; DOC11.
- **Gaps and limitations:**
  - **No tool here lists App installations or their permissions.** The installation settings are visible only to the owner.
  - **OB3 is a role, not a permission grant.** It does not show whether a token holds Administration.
  - **No tool proves the permission absent.** That the tool set lacks a ruleset operation does not show it.
  - **Other installed Apps,** if any, could not be enumerated.
- **Status: unresolved.**

### Summary

| #   | Requirement (§2.6)                                          | Observed here                                   | Documented                                                        | Status         |
| --- | ----------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------- | -------------- |
| E1  | The account's current plan                                  | personal account; plan not readable             | `plan.name` in `GET /user`                                        | **Unresolved** |
| E2  | A tag ruleset, created and Active, for a private repository | nothing                                         | tied to Team and Enterprise; Free only for public; Pro not stated | **Unresolved** |
| E3  | The bypass list, and "Repository admin"                     | nothing                                         | admins eligible; no organization condition stated for rulesets    | **Unresolved** |
| E4  | Both targets, and an exclusion                              | nothing                                         | `fnmatch`, include and exclude                                    | **Unresolved** |
| E5  | The four rules for tag rulesets                             | nothing                                         | all four described for "branches or tags"                         | **Unresolved** |
| E6  | The admin edits or disables a ruleset; history              | nothing                                         | editing and disabling described, not who; history endpoints exist | **Unresolved** |
| E7  | The token kinds inheriting the admin bypass                 | not attempted (§3 test forbidden here)          | not stated                                                        | **Unresolved** |
| E8  | The integration's, or any App's, administration permission  | identity has the admin role; grant not readable | Administration governs ruleset writes (summary only)              | **Unresolved** |

## 5. Is the personal-repository approach viable?

**Not established, and not shown viable.**

- **Against it, documented:** for a private repository, every plan-level statement read today ties rulesets to GitHub Team or Enterprise (DOC1, DOC3, DOC4). Free's pricing entry reads "Public repositories". No document addresses Pro, or this account's plan.
- **For or against it, observed:** nothing. E1 and E2 decide it, and neither could be observed.
- **What would make it viable,** in the plan's terms (§2.3): E2 to E5 all positive. That is, an Active tag ruleset with both targets and the four rules, and a bypass list accepting "Repository admin", on this private personal repository.
- **What stays, even then:**
  - **B7.** Ruleset B's admin bypass would cover every request authenticated as the owner (plan §2.5). This container holds two such routes (OB3, OB5), so separating agents from lock creation would remain a rule, not a technical control.
  - **E6 and E7** would still be open.
- **What triggers D7 is unresolved.** §2.3 says it is triggered if ruleset B cannot have a bypass list here, or if rulesets cannot be enforced here. Neither has been established, so the evidence does not yet trigger D7. No D7 choice is made in this report.

## 6. Is an organization on Team or Enterprise, with a dedicated App or team bypass identity, necessary?

**Not established either way.** Two separate questions depend on it.

1. **For rulesets A and B themselves.**
   - **Documented:** an organization on Team or Enterprise is the only route the documentation positively states for a private repository (DOC1, DOC3, DOC4).
   - **When it becomes necessary for this purpose:** only if E1 and E2 show that this private personal repository cannot hold an Active tag ruleset, or E3 that its ruleset cannot have the admin bypass. Both are unresolved.
2. **For a technical separation of lock creation from agents (B7).**
   - **Within this personal repository, no role bypass can separate them.** Every request as the owner holds the admin role (DOC8, OB3, OB5).
   - **The bypass identities GitHub documents** include teams and GitHub Apps (DOC3, DOC4, DOC7). The plan's §2.5 item 4 says such a separation needs an organization, with a dedicated team or App held by no agent.
   - **This task did not re-verify** that teams exist only in organizations.
   - **An App on a personal repository.** Whether a personal repository's ruleset can list an App is part of E3, and unverified. Ruleset B's specification forbids listing any App in any case (§2.2).
   - **A `User` actor type,** if offered (DOC7), would name the owner. Agents act as the owner, so it would separate nothing.
   - **What decides it:** whether this separation is required is decision D9, which this report does not make.

**In short:**

- **The organization route is the documented one.** It is necessary for rulesets A and B if E1 to E3 come out negative.
- **It is the only route the plan identifies for a technical separation.** Whether that separation is wanted is the owner's decision.

## 7. How the owner can close each item

These follow the plan's "How" column. Each is a read or an unsaved view, apart from where noted. Results should be recorded verbatim with the date.

| #        | Read-only step (owner)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1       | Settings, Billing and plans: record the plan's name. Or, with the owner's own token, `gh api user --jq .plan.name`; a classic token needs `read:user`                                                                                                                                                                                                                                                                                                                                   |
| E2 to E5 | The repository's Settings, Rules, Rulesets, "New ruleset", "New tag ruleset". Record any upgrade prompt verbatim; whether the bypass list and "Repository admin" are offered; whether both targets and an exclusion are accepted; which rules are listed.<br>Leave the page **without saving**. Saving creates a ruleset, which needs the owner's separate authorization (plan §2.6).<br>Also `gh api -i repos/{owner}/{repo}/rulesets`, a read: record the status and message verbatim |
| E6       | Only once a ruleset exists under a separate authorization: its page, and `GET …/rulesets/{id}/history`                                                                                                                                                                                                                                                                                                                                                                                  |
| E7       | Only by the §3 test, step P7, under its own explicit authorization                                                                                                                                                                                                                                                                                                                                                                                                                      |
| E8       | github.com Settings, Applications, Installed GitHub Apps. For each App, under Configure, record its "Repository permissions", above all "Administration", and the repositories it can reach. Also record the "Authorized GitHub Apps" and "Authorized OAuth Apps" lists                                                                                                                                                                                                                 |

## 8. Notes for the owner

No document was changed. The proposal, the plan, STATUS and CLAUDE.md are untouched, as this task requires.

1. **A documentation difference, unresolved.** Two committed documents say that individual users are not a documented bypass category:
   - the blocker-resolution plan's §2.4: "the bypass is by role, since individual users are not a documented bypass category";
   - the proposal's §9.1, item 1, "Why a role": "GitHub's documentation lists roles, teams, GitHub Apps and Dependabot as bypass actors, not individual users".

   The REST schema read today lists `User` among `actor_type` values (DOC7), while the UI's eligibility list names no individual users (DOC4). Neither was observed for this repository, and this report does not resolve the difference. Neither document is amended. Any change to them is for a later, authorised revision.

2. **Re-read and unchanged.** The plan's §2.1 quotes from "About rulesets", the pricing row, "GitHub's plans", the protected-branch bypass sentence, the REST `OrganizationAdmin` note and the tag protection 404 were all read again today, and match.
3. **Reliability of the documentary evidence.**
   - **Truncation.** Three REST pages were too long to read whole: rulesets, App permissions and fine-grained token permissions. DOC11 and the per-endpoint permission text are summary only.
   - **Change over time.** The pricing page and the documentation can change. These readings are as of 2026-11-27.
4. **No secret was handled.** Only git configuration key names were printed, and the headers were filtered to the four scope and permission names.

**Stop.** This report ends the authorised task. D7 is not decided. D2, D8, D9, D10, the independent review and O1 are not begun. The evidence was gathered with no commit or push. On the owner's approval, the report was then committed as `research/r-a1/closeout/G3-D1-EVIDENCE-REPORT.md`, with STATUS session 21.
