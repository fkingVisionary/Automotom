# G3: D1 evidence report (revision 3)

Revision 3, prepared on 2026-11-27 for the owner's review, and approved by the owner for commit the same day (STATUS session 22). It replaces revision 1, which stays in history at `fe4c39e`. **O1 remains withheld.**

- **Revision 1** was committed as `fe4c39e` (STATUS session 21). It gathered what this session's tools could reach.
- **Revision 2 added:**
  - the owner's manual inspection of the GitHub settings, reported to this session on 2026-11-27 (§2);
  - GitHub's documentation on the organization route, read the same day (§4, DOC13 to DOC20).
- **Revision 3 corrects one classification,** on the owner's review of revision 2:
  - E2 is unresolved, since the editor's capability to create and activate a tag ruleset was not inspected;
  - B1, the required ruleset enforcement, is recorded separately, as failed for the current repository (§5, §7). The conclusion about the enforcement failure is unchanged;
  - §7's statement about tag refs is narrowed to what was verified;
  - the owner's further observation OW6 is recorded.
- **It authorises nothing,** and decides none of D2, D7, D8, D9 or D10. Its recommendations (§10) are for the owner to decide.

**The result:**

| #        | Status                                 | In brief                                                                                                                                                  |
| -------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1       | **satisfied**                          | the plan is GitHub Free                                                                                                                                   |
| E2       | **unresolved**                         | the Rulesets page and "New ruleset" are available, but the editor's capability to create and activate a tag ruleset was not inspected                     |
| E3 to E7 | **unresolved**                         | not inspected or tested; they must now be gathered on whatever repository the chosen route would use                                                      |
| E8       | **unresolved**, in part obtained       | five Apps are installed, and no dedicated lock-management App exists. Their permissions are not recorded                                                  |
| B1       | **failed**, for the current repository | the required enforcement is unavailable: "Your rulesets won't be enforced on this private repository until you move to GitHub Team organization account." |

**What follows from it:**

- **The current repository cannot enforce the rulesets.** This private repository, on a personal account on GitHub Free, cannot enforce the private-repository rulesets A and B (§7). So B1 has failed for this repository, whatever E2's answer. By the plan's §2.3, that triggers D7.
- **An organization on GitHub Team is the apparent prerequisite** for enforcement. It is necessary on the evidence, not shown to be sufficient.
- **It does not by itself solve the bypass problem (B7).** Nothing about an organization's bypass identities is verified (§8).

## 1. Scope and method

**The state, verified before revising:**

- the tree is clean;
- HEAD and `origin/ccr-65bf8c16-hm49n3` are both `fe4c39e12a76d1b0b11f7040a749b655155eaca9`;
- the reference-model branch is at `ea890c6`, locally and on GitHub.

**Four kinds of statement are kept apart throughout:**

- **Owner-observed (OW).** Reported by the owner from a manual inspection of GitHub's settings. This session cannot open those pages, so OW items are recorded as the owner's report and were not re-observed. They are the evidence the plan's §2.6 asks for: "Each item is to be gathered by the owner".
- **Session-observed (OB).** Read by this session's tools from this repository or account, on 2026-11-27 (§3, unchanged from revision 1, with one addition).
- **Documented (DOC).** Stated in GitHub's public documentation or pricing, read on 2026-11-27 (§4). It describes GitHub in general, not this account, and nothing documented is counted as verified here.
- **Unverified for this account.** A capability that neither observation nor documentation establishes.

**The statuses:**

- **Satisfied:** the evidence is obtained, and the item is established. E1's subject is a fact, the plan, so satisfied means the fact is known.
- **Failed:** the evidence is obtained, and shows that the current repository cannot meet the requirement. In revision 3 only B1 has this status; no E item does.
- **Unresolved:** the evidence is not obtained, or only in part.

**E items and B1 are classified separately.**

- **An E item** is an evidence question of the plan's §2.6, as worded there.
- **B1** is the blocker those items serve (proposal §10.2; plan §7): that rulesets A and B can be enforced on the canonical repository.
- **One can be settled without the other.** OW3 settles B1 for this repository without answering E2's question.

**What revisions 2 and 3 used, all read-only:**

- the owner's report, and the owner's review of revision 2, which describes the screenshot behind OW3 and OW6;
- eight more public GitHub pages, read by a fetch agent that returned verbatim quotes, with prompts holding no repository, account or personal detail;
- `git grep` of the tracked files, for the account's name;
- `git status`, `rev-parse` and `ls-remote`.

**What did not happen:**

- no organization was created, no repository was transferred, no subscription was changed, no App was installed, and no GitHub setting was modified;
- no ruleset, credential, token or permission changed;
- no atomicity test, no research workload, and no G3 implementation;
- no commit or push while revisions 2 and 3 were prepared;
- no code, test, guard, proposal, plan or CLAUDE.md change, and no STATUS change beyond session 22's entry.

## 2. Owner-observed (revisions 2 and 3)

Reported to this session by the owner on 2026-11-27, from a manual inspection of the GitHub settings. OW6 was reported with the owner's review of revision 2, from the same screenshot as OW3.

| #   | Observation, as reported                                                                                                                                | Bears on                                                                                                                                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| OW1 | The account's plan is GitHub Free                                                                                                                       | E1                                                                                                                                                                                                                                         |
| OW2 | The repository is private, and owned by the owner's personal account                                                                                    | E2's premise; agrees with OB1 and OB2                                                                                                                                                                                                      |
| OW3 | The repository's rulesets page states: "Your rulesets won't be enforced on this private repository until you move to GitHub Team organization account." | B1, for this repository: the required enforcement is unavailable (§7). It is the prompt that E2's inspection is to record verbatim (§2.6), but it does not answer E2's question. It makes E3 to E5 moot for enforcement on this repository |
| OW4 | No rulesets currently exist                                                                                                                             | E6; B1                                                                                                                                                                                                                                     |
| OW5 | Installed GitHub Apps: Claude, Cursor, Fly.io, Lovable and Railway. No dedicated EAE lock-management App exists                                         | E8; D9                                                                                                                                                                                                                                     |
| OW6 | The repository's Rulesets page is accessible, and its "New ruleset" button is available                                                                 | E2's starting point. It does not show whether a tag ruleset can be created or set Active                                                                                                                                                   |

**Not reported, and so not known:**

- **anything inside the editor,** which was not opened: whether "New tag ruleset" would let a tag ruleset be created and set Active (E2), or offer a bypass list, both targets, an exclusion, or the four rules (E3 to E5);
- each installed App's repository permissions, Administration and Contents among them;
- each App's repository access: all repositories, or only selected ones;
- the "Authorized GitHub Apps" and "Authorized OAuth Apps" lists.

## 3. Session-observed (revision 1, with one addition)

| #    | Observation                                                                                                                                                                                                | Source and method                                                           | Time (UTC)                      |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------- |
| OB1  | The account `fkingVisionary` is `"type": "User"`, `"site_admin": false`                                                                                                                                    | `gh api -X GET search/users -f q='user:fkingVisionary'`                     | 2026-11-27 03:28                |
| OB2  | The repository is `"private": true`, `"visibility": "private"`, owner `"type": "User"`, default branch `main`, not archived                                                                                | `gh api -i -X GET search/repositories -f q='repo:fkingVisionary/Automotom'` | 03:28                           |
| OB3  | The authenticated identity's permissions on the repository: `admin`, `maintain`, `push`, `triage` and `pull` all `true`                                                                                    | the same response, `items[0].permissions`                                   | 03:28                           |
| OB4  | Response headers: `X-Oauth-Scopes:` empty; `X-Accepted-Oauth-Scopes:` empty; `X-Accepted-Github-Permissions: allows_permissionless_access=true`                                                            | the same response's headers, filtered to these names                        | 03:28                           |
| OB5  | The session's GitHub tools authenticate as login `fkingVisionary`. The profile they return has no plan field and no type field                                                                             | `get_me`                                                                    | before 03:28                    |
| OB6  | One collaborator, `fkingVisionary`, `role_name` `admin` (affiliation `all`)                                                                                                                                | `list_repository_collaborators`                                             | before 03:28                    |
| OB7  | Team memberships: `null`                                                                                                                                                                                   | `get_teams`                                                                 | before 03:28                    |
| OB8  | Three branches, each `"protected": false`: `main` at `a0dda88`, `ccr-65bf8c16-hm49n3` at `e6c9c08` at the time, and `ccr-65bf8c16-hm49n3-reference-model` at `ea890c6`                                     | `list_branches`                                                             | before 03:28                    |
| OB9  | No tags: `list_tags` returns `[]`, and `git ls-remote --tags origin` prints 0 lines                                                                                                                        | `list_tags`; `git ls-remote`                                                | 03:28, and again for revision 2 |
| OB10 | Origin is `https://github.com/fkingVisionary/Automotom`. `git ls-remote --get-url` of the canonical constant prints the constant unchanged                                                                 | `git remote get-url origin`; `git ls-remote --get-url`                      | 03:32                           |
| OB11 | The git configuration's key names include no `credential.helper` and no `http.*.extraheader`                                                                                                               | `git config --list --name-only`; values not read                            | 03:28                           |
| OB12 | The session's tools give no way to read rulesets, repository settings, billing, or App installations and their permissions. This environment's documentation says the integration is the Claude GitHub App | the session's tool list; `read_documentation`                               | before 03:28                    |
| OB13 | **New.** Only three tracked files name the account: `docs/STATUS.md`, this report and `G3-REGISTERED-REPLAY-PROPOSAL.md`. No registered, frozen or code file does                                          | `git grep -l fkingVisionary`                                                | revision 2                      |

**What these show:**

- **OW1, OW2 and OB1, OB2 agree.** The repository is owned by a personal account, not an organization.
- **OB3 is a role, not a permission grant.** It is the identity's repository role. With OB6, and the single-owner rule (DOC8), that identity is the owner. This is an inference, marked as one. OB4 does not establish the kind of token.
- **OB7 and OB8 are not used as evidence.** As revision 1 noted, `null` may reflect the token's reach, and the pages read do not say whether `protected` reflects rulesets.

## 4. Documented GitHub behaviour (not observed here)

**Revision 1's DOC1 to DOC12** were read on 2026-11-27 and are unchanged; revision 1's §3 quotes them. In brief:

| #     | Page                                   | The point                                                                                                                                                                                                                         |
| ----- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DOC1  | github.com/pricing                     | "Repository rules": Free "Public repositories", Team "Included", Enterprise "Included"; no Pro column                                                                                                                             |
| DOC2  | "GitHub's plans"                       | Pro lists "Protected branches" for private repositories, not rulesets                                                                                                                                                             |
| DOC3  | "About rulesets"                       | "for customers on GitHub Team and GitHub Enterprise plans"; aggregation, the most restrictive applying; "For organizations on the GitHub Enterprise plan, you can set up rulesets at the organization level"                      |
| DOC4  | "Creating rulesets for a repository"   | "New tag ruleset"; the bypass categories, among them "Repository admins, organization owners, and enterprise owners", "Teams, excluding secret teams." and "GitHub Apps"; "Always allow"; `fnmatch` patterns, include and exclude |
| DOC5  | "Available rules for rulesets"         | the four rules, each for "branches or tags"                                                                                                                                                                                       |
| DOC6  | "Managing rulesets for a repository"   | editing, disabling and deleting described; who may, and history, not stated                                                                                                                                                       |
| DOC7  | REST, repository rules                 | `actor_type`: `Integration`, `OrganizationAdmin`, `RepositoryRole`, `Team`, `DeployKey`, `User`; "OrganizationAdmin is not applicable for personal repositories."                                                                 |
| DOC8  | personal repository permission levels  | "a single owner who has full control"; collaborators get write access at most                                                                                                                                                     |
| DOC9  | "About protected branches"             | bypass lists need an organization, for branch protection rules                                                                                                                                                                    |
| DOC10 | REST, users                            | `GET /user` has `plan.name`                                                                                                                                                                                                       |
| DOC11 | REST, App and fine-grained permissions | ruleset writes and history need Administration (write). **Summary only**                                                                                                                                                          |
| DOC12 | "Managing tag protection rules"        | 404                                                                                                                                                                                                                               |

**New in revision 2** (read 2026-11-27; quotes verbatim as the fetch agent returned them):

| #     | Page (URL)                                                                                   | Statement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DOC13 | docs.github.com/en/organizations/…/roles-in-an-organization                                  | "Organization owners have complete administrative access to your organization."<br>"This role should be limited, but to no less than two people, in your organization."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| DOC14 | …/managing-repository-roles/repository-roles-for-an-organization                             | "organization owners have admin access to every repository owned by the organization".<br>Admin is "full access to the project, including sensitive and destructive actions".<br>**Summary only:** the Admin-only rows "Manage branch protection rules and repository rulesets" and "Delete or transfer repositories out of the organization". The page was truncated, so this wording is unverified                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| DOC15 | docs.github.com/en/repositories/creating-and-managing-repositories/transferring-a-repository | **Who may:** "To transfer a repository you must have administrator access to the repository."; "you must have permission to create repositories in the receiving organization".<br>**What moves:** "its issues, pull requests, wiki, stars, and watchers are also transferred"; "webhooks, services, secrets, or deploy keys … will remain associated".<br>**Redirects:** "All links to the previous repository location are automatically redirected to the new location."; "When you use `git clone`, `git fetch`, or `git push` on a transferred repository, these commands will redirect to the new repository location or URL." If a new repository or fork is created at the previous location, "the redirects to the transferred repository will be permanently deleted."<br>**Not stated:** tags, rulesets and GitHub App installations |
| DOC16 | …/renaming-a-repository                                                                      | "If you create a new repository under your account in the future, do not reuse the original name of the renamed repository."; "If you do, redirects to the renamed repository will no longer work."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| DOC17 | docs.github.com/en/apps/…/authenticating-with-a-github-app-on-behalf-of-a-user               | "When operating on behalf of a user": "The app can only access resources that the user has access to."; "The app can only access resources that it has permission to access."; "The app can only access resources in an account where it is installed."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| DOC18 | docs.github.com/en/apps/using-github-apps/reviewing-and-modifying-installed-github-apps      | **For a personal account:** "Under "Integrations," click **Applications**", then "Installed GitHub Apps".<br>**For an organization:** "under "Third-party Access," click **GitHub Apps**".<br>**Permissions and access:** "Under "Permissions," review the permissions that the GitHub App has."; "Under "Repository access," select **All repositories** or **Only select repositories**."<br>**Who may change them:** "Organization owners can change the repository access for an app installed on their organization."; "Repository administrators can also add their repositories to an existing installation regardless of the app's permissions."                                                                                                                                                                                        |
| DOC19 | github.com/pricing                                                                           | Team: "$4USD", "per user / month". Enterprise: "$21USD", "per user / month". Free: "$0USD"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| DOC20 | docs.github.com/en/organizations/…/creating-a-new-organization-from-scratch                  | the steps end "Follow the prompts to create your organization." The plans are not named on the page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

## 5. E1 to E8, revised

The requirement is the plan's §2.6, verbatim.

### E1. "The account's current plan"

- **Evidence:** GitHub Free (OW1). It agrees with OB1, a personal account.
- **Source and verification:** the owner's inspection of Settings, Billing and plans, one of the two methods §2.6 names. This session cannot read the plan (OB5, OB12), so it is the owner's report, not re-observed.
- **Gaps:** none for E1.
- **Status: satisfied.** Still needed: nothing.

### E2. "Whether a tag ruleset can be created and set Active for a private repository of this account"

- **Evidence:**
  - **Owner-observed:** the Rulesets page is accessible, and "New ruleset" is available (OW6). The page states "Your rulesets won't be enforced on this private repository until you move to GitHub Team organization account." (OW3). No rulesets exist (OW4).
  - **Documented:** "New tag ruleset" is described (DOC4). Rulesets for private repositories are tied to Team and Enterprise (DOC1, DOC3).
- **Source and verification:** the owner's inspection of the repository's Settings, Rules, Rulesets. The prompt is recorded verbatim, as §2.6 asks.
- **What this establishes, and what it does not:**
  - **It establishes** that a ruleset on this repository would not be enforced. That settles B1 for this repository (§7), not E2.
  - **It does not establish** whether the editor lets a tag ruleset be created and set Active. The editor was not opened, and no ruleset was created.
- **Gaps:**
  - **The editor's capability itself.** Viewing "New tag ruleset" without saving would show whether creation and an Active status are offered. Establishing it fully means saving a ruleset, which changes the repository's settings and needs separate authorization.
  - **Other plans.** The message names a GitHub Team organization account. It does not mention GitHub Pro or Enterprise. Whether a personal Pro plan would enforce rulesets on a private repository is not observed, and no document read says it would.
- **Status: unresolved.** Still needed: inspection of "New tag ruleset". On this repository it would not change B1. On any other route it must be gathered on that route's repository.

### E3. "Whether the bypass list is offered, and whether "Repository admin" can be added"

- **Evidence:**
  - **Observed:** nothing; it was not reported.
  - **Documented:** DOC4 and DOC7. Repository admins, organization owners, teams and Apps are bypass-eligible. `OrganizationAdmin` is not applicable for personal repositories.
- **Gaps:**
  - **On this repository it no longer bears on the outcome,** since no ruleset here would be enforced (OW3; B1, §7).
  - **On an organization,** it must be inspected there. Who holds "Repository admin" also changes: organization owners hold admin on every repository (DOC14).
- **Status: unresolved.** Still needed: inspection of the editor on the route's repository.

### E4. "Whether both targets are accepted, and an exclusion"

- **Evidence:** nothing observed. Documented: `fnmatch` patterns, include and exclude (DOC4, DOC7).
- **Gaps:** as for E3: moot on this repository, and needed on the route's repository.
- **Status: unresolved.** Still needed: inspection on the route's repository.

### E5. "Whether the four rules are offered for tag rulesets"

- **Evidence:** nothing observed. Documented: the four rules for "branches or tags" (DOC5, DOC7).
- **Gaps:** as for E3.
- **Status: unresolved.** Still needed: inspection on the route's repository.

### E6. "Whether the admin can edit or disable a ruleset, and whether a ruleset history is kept"

- **Evidence:**
  - **Owner-observed:** no rulesets exist (OW4), so there is nothing to inspect.
  - **Documented:** editing and disabling are described (DOC6), and history endpoints exist (DOC7, DOC11 summary only). In an organization, admin holders are named, but who may edit a ruleset is stated only in summary-only wording (DOC14).
- **Gaps:** it needs an existing ruleset on the route's repository, which needs its own authorization.
- **Status: unresolved.** Still needed: inspection once a ruleset exists, under authorization.

### E7. "Which token kinds inherit the admin bypass"

- **Evidence:**
  - **Not attempted;** it needs the plan's §3 test, step P7.
  - **Documented, and relevant, but not about bypass:** an App acting for a user "can only access resources that the user has access to" and "that it has permission to access" (DOC17).
- **Gaps:**
  - **The §3 test cannot run as specified on the current account.** Its disposable repository is to be "on the same account and plan", with rulesets A and B configured on it (§3.2, step P1). A private repository of this account cannot enforce them (OW3; B1, §7).
  - **Where it can run** follows from D7.
- **Status: unresolved.** Still needed: the §3 test, under its own authorization, on the route's account and plan.

### E8. "Whether this environment's integration, or any installed App, holds the administration permission"

- **Evidence:**
  - **Owner-observed:** the installed GitHub Apps are Claude, Cursor, Fly.io, Lovable and Railway, and no dedicated EAE lock-management App exists (OW5).
  - **Session-observed:** this environment's tools act as the owner (OB5), and its integration is the Claude GitHub App (OB12). The `gh` credential's identity has the admin role (OB3).
  - **Documented:** each installed App's "Permissions" and "Repository access" are shown under Applications, Installed GitHub Apps (DOC18). Ruleset writes need Administration (DOC11, summary only). A user token from an App is limited by the App's own permissions (DOC17).
- **Gaps:**
  - **The question itself is not answered.** No App's Administration permission, or other permission, was recorded, nor its repository access. Whether the Claude GitHub App holds Administration on this repository is unknown.
  - **On an organization,** the question applies again to each App installed there (DOC18).
- **Status: unresolved, in part obtained.** Still needed: each App's "Repository permissions" (above all Administration and Contents) and its "Repository access", recorded from Installed GitHub Apps. This is read-only, and can be done now (§11).

### Summary

The E items:

| #   | Requirement (§2.6)                                          | Evidence now                                                                          | Status                   | Still needed                                                            |
| --- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------- |
| E1  | The account's current plan                                  | GitHub Free (OW1)                                                                     | **satisfied**            | nothing                                                                 |
| E2  | A tag ruleset, created and Active, for a private repository | the Rulesets page and "New ruleset" are available (OW6); the editor was not inspected | **unresolved**           | inspection of "New tag ruleset", here and on the route's repository     |
| E3  | The bypass list, and "Repository admin"                     | documented only                                                                       | **unresolved**           | inspection, on the route's repository                                   |
| E4  | Both targets, and an exclusion                              | documented only                                                                       | **unresolved**           | inspection, on the route's repository                                   |
| E5  | The four rules for tag rulesets                             | documented only                                                                       | **unresolved**           | inspection, on the route's repository                                   |
| E6  | Editing, disabling, history                                 | no ruleset to inspect (OW4)                                                           | **unresolved**           | inspection, once a ruleset exists under authorization                   |
| E7  | Token kinds inheriting the admin bypass                     | not attempted                                                                         | **unresolved**           | the §3 test, on the route's account and plan                            |
| E8  | Administration permission of the integration or any App     | five Apps installed, no lock App (OW5); permissions not recorded                      | **unresolved** (in part) | each App's permissions and repository access; again on any organization |

**B1, the blocker** (proposal §10.2; plan §7): that rulesets A and B can be enforced on the canonical repository.

- **Failed, for the current repository:** "Your rulesets won't be enforced on this private repository until you move to GitHub Team organization account." (OW3).
- **It remains a blocker,** now awaiting the owner's route (D7).

## 6. Confirmed, and still needed

**Confirmed** (owner-observed, with session observations in agreement):

- the plan is GitHub Free;
- the repository is private, on a personal account;
- its Rulesets page is accessible, and "New ruleset" is available;
- a ruleset on it would not be enforced, so B1 has failed for this repository;
- no ruleset exists;
- five third-party GitHub Apps are installed, and no dedicated lock App.

**Still needing inspection:**

- E2: whether a tag ruleset can be created and set Active, here and on the route's repository;
- E3 to E5, on the route's repository;
- E6, once a ruleset exists;
- E8: the Apps' permissions and repository access, now and on any organization.

**Still needing testing:** E7, with the atomicity properties, by the plan's §3 under its own authorization.

**Unverified for this account, or for any organization:** every capability E2 to E8 asks about.

## 7. The current repository cannot enforce the required rulesets

**The finding.** This private repository, owned by a personal account on GitHub Free, cannot enforce the private-repository rulesets A and B of the plan's §2.2.

This is B1's failure for the current repository. It does not depend on E2, which stays unresolved. Whether or not the editor would create and activate a tag ruleset, a ruleset here would not be enforced.

- **The basis:**
  - **observed:** OW1, OW2 and OW3, with OB1 and OB2 in agreement;
  - **documented:** DOC1 and DOC3, consistent with it.
- **What it means, by the plan's §2.3:**
  - "If rulesets cannot be enforced here at all: the lock has no protection." That "triggers decision D7 of the proposal (§10.3)." D7 is therefore now triggered.
  - B1 has failed for this repository. It stays open for any other route.
- **Today:**
  - no ruleset exists (OW4), and no tag exists (OB9);
  - no G3 ruleset currently protects refs under `refs/tags/research-execution` against creation, update or deletion. None exists (OW4), and none would be enforced here (OW3). No other mechanism that might restrict such refs was inspected;
  - nothing depends on it while O1 is withheld and no registered execution is authorised.
- **The personal-repository approach** is not viable on GitHub Free, by observation. No evidence shows it viable on any personal plan. Revision 1's "not established, and not shown viable" is replaced by this.

## 8. The route through an organization on GitHub Team

### 8.1 Why it is the apparent prerequisite

- **Observed:** GitHub's own message on this repository names a "GitHub Team organization account" as the condition for enforcement (OW3).
- **Documented, and consistent with it:**
  - pricing lists repository rules as "Included" on Team and Enterprise (DOC1);
  - "About rulesets" ties them to Team and Enterprise (DOC3).
- **Enterprise.** It is also documented to include rulesets, and alone among the plans read it offers organization-level rulesets (DOC3), at $21 per user per month (DOC19). The message does not name it.

**So an organization on Team, or on Enterprise, is necessary on the evidence.** It is not shown to be sufficient: E2 to E8 are unverified on any organization.

### 8.2 What the route would involve (documented; none of it done)

- **Creating the organization,** with the plan chosen during creation's prompts (DOC20). Team is shown at $4 per user per month (DOC19).
- **Transferring the repository.** It needs administrator access to it and permission to create repositories in the organization (DOC15).
  - **What moves:** issues, pull requests, wiki, stars and watchers move, and webhooks, secrets and deploy keys stay associated.
  - **Redirects:** links, `git clone`, `git fetch` and `git push` redirect from the old location. A new repository or fork at the old location deletes the redirects permanently (DOC15).
  - **Not stated:** what happens to tags, rulesets and App installations.
- **Installing Apps.** Each App that should reach the repository, this environment's Claude App among them, is installed on the organization, with its own permissions and repository access. Organization owners can change them (DOC18).

### 8.3 What an organization would not settle by itself: the bypass problem

None of these points is verified on an organization. Each needs E3, E6, E7 and E8 gathered on the organization's own configuration.

1. **The role bypass still covers the owner's tools.**
   - Organization owners have admin access to every repository of the organization (DOC14).
   - If ruleset B's bypass stays "Repository admin" and the owner is an organization owner, every request authenticated as the owner still bypasses B. That includes this environment's tools (OB3, OB5).
   - B7 is then unchanged from today.
2. **More owners, more bypass.** GitHub advises "no less than two" owners (DOC13), and each would hold the admin role.
3. **Rulesets stay editable by admins.**
   - On Team, rulesets are repository rulesets; organization-level rulesets are documented for Enterprise only (DOC3).
   - Editing and disabling are described (DOC6), and the Admin role manages rulesets (DOC14, summary only).
   - So an agent acting as an owner, through a token whose permissions include Administration, could edit or disable rulesets A and B. That would defeat any bypass design.
   - **What decides it** is whether the Claude App, or any App installed on the organization, holds Administration. That is E8, which is unresolved. The documentation says an App's user token is limited by the App's own permissions (DOC17), but this is not verified.
4. **A dedicated team** separates lock creation only if no account an agent authenticates as is a member. Agents today authenticate as the owner (OB5), so a team that includes the owner separates nothing. Teams are documented as bypass-eligible (DOC4); nothing is verified.
5. **A dedicated App** does not exist today (OW5). It would separate lock creation only if all of these hold:
   - its bypass applies to its own tokens, which is evidence of E7's kind;
   - its private key and tokens are held by no agent;
   - ruleset B names it.

   The plan's §2.2 says ruleset B "Must never … list any GitHub App, integration or deploy key". A dedicated-App bypass therefore conflicts with the current specification. This report does not resolve that; it belongs to D9.

### 8.4 Consequences for the proposal, if this route were chosen (nothing amended)

- **The canonical remote.**
  - `CANONICAL_REMOTE = "https://github.com/fkingVisionary/Automotom.git"` (proposal §4.1.1), and the pin "The canonical repository is `fkingVisionary/Automotom`" (§9.3), name the personal account.
  - After a transfer, git operations on the old URL are redirected (DOC15). But the constant would name a location that is no longer the repository's own, and a new repository or fork there would end the redirect permanently.
  - The constant and the pin would need to name the organization's repository before implementation. No registered, frozen or code file names the account (OB13).
- **Who holds the admin role.** The plan's §2.4 ("in a personal repository only the owner") and the proposal's §9.1 item 1 rest on the personal account's single owner. In an organization, every owner and anyone granted Admin holds it (DOC13, DOC14).
- **The atomicity test.** Its disposable repository would be on the organization's plan (plan §3.2).
- **The `User` discrepancy** of §12 remains unresolved.
- **B6.** The human independent review would come after these amendments.

## 9. Routes not assessed

- **GitHub Pro.** The message names only a Team organization account, and no document read says Pro enables rulesets on a private repository. Nothing further was assessed.
- **GitHub Enterprise.** It is documented as including rulesets, with organization-level rulesets (DOC3, DOC19). Nothing further was assessed.
- **A public repository.** Pricing lists repository rules on Free for "Public repositories" (DOC1). This is not among D7's options, and would publish the repository's entire contents, research material included. It was not assessed.

## 10. Recommended next decisions

These are recommendations only. Each decision is the owner's, and none is made here.

| #   | Recommended next step                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Why now                                                                                                                                   | Needs                                                                                                   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| R1  | **Complete E8 on the current account.** For Claude, Cursor, Fly.io, Lovable and Railway, record from Installed GitHub Apps each App's "Repository permissions", above all Administration and Contents, and its "Repository access"                                                                                                                                                                                                                                                       | read-only and immediate. It bears on D9, and on which Apps an organization would carry over, whichever route is chosen                    | the owner's inspection only                                                                             |
| R2  | **Decide D7, now triggered (§7).** The options of the proposal's §10.3 against the evidence:<br>– **an organization on Team or Enterprise:** the only route the observed message and the documentation support; necessary, not shown sufficient (§8);<br>– **change the personal plan:** no evidence supports it, and the observed message names only a Team organization account;<br>– **execute no registered workload:** needs no GitHub change; no new registered workload would run | B1 has failed for this repository (§7)                                                                                                    | the owner's decision                                                                                    |
| R3  | **If D7 leans to an organization, verify before transferring.** Decide it in principle first. Then, under separate authorization:<br>– create the organization on Team;<br>– on a disposable private repository there, holding synthetic content only, gather E2 to E6 and E8 by inspection;<br>– gather E7 and the atomicity properties by the plan's §3 test.<br>The canonical repository stays where it is until that evidence is reviewed                                            | a transfer is hard to undo cleanly. The old location's redirect is fragile (DOC15), and nothing on an organization is yet verified (§8.3) | separate authorizations: the organization, its subscription, the disposable repository, and the §3 test |
| R4  | **Decide D9 with that evidence.** Restate its options against the organization's verified behaviour:<br>– the rule-based control;<br>– a dedicated team;<br>– a dedicated App, which conflicts with the plan's §2.2 as written.<br>Note that no option separates agents while their tokens can edit rulesets (§8.3, point 3)                                                                                                                                                             | the bypass identity shapes the organization's set-up: its owners, teams and Apps                                                          | R1 and R3                                                                                               |
| R5  | **Then a proposal revision (revision 6), authorised separately.** It would cover:<br>– the canonical remote and pin;<br>– the admin-role premise of §9.1 and plan §2.4;<br>– ruleset B's bypass, per D9;<br>– the `User` discrepancy;<br>– the test's location.<br>Then D8, D10, the human independent review (B6) and O1, in the plan's §7 order                                                                                                                                        | the amendments follow from D7 and D9                                                                                                      | D7, D9                                                                                                  |
| R6  | **The transfer itself, and configuring rulesets A and B on the canonical repository,** only under explicit authorization, after R3 to R5 and before any registered execution. Their timing relative to implementation is the owner's                                                                                                                                                                                                                                                     | they change GitHub settings                                                                                                               | explicit authorization                                                                                  |

**Not affected by these observations:** D8, property 3, and D10, line 56's opening clause.

**Nothing needs changing on the current repository** while O1 is withheld.

## 11. How the owner can close the remaining items

Each step is a read, or a view left without saving, unless noted.

| #        | Step                                                                                                                                                                                                                                                                                                                                          |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1       | done (OW1)                                                                                                                                                                                                                                                                                                                                    |
| E2       | the "New tag ruleset" editor: record whether creation and an Active status are offered, and leave without saving. Saving creates a ruleset, which needs separate authorization. On this repository it would not change B1 (§7). On another route, do it on that route's repository                                                            |
| B1       | failed for the current repository (OW3); open for any other route                                                                                                                                                                                                                                                                             |
| E3 to E5 | on the route's repository: Settings, Rules, Rulesets, "New ruleset", "New tag ruleset". Record whether the bypass list and "Repository admin" are offered, whether both targets and an exclusion are accepted, and which rules are listed. Leave without saving                                                                               |
| E6       | only once a ruleset exists on the route's repository, under separate authorization: its page, and `GET …/rulesets/{id}/history`                                                                                                                                                                                                               |
| E7       | only by the §3 test, step P7, under its own explicit authorization, on the route's account and plan                                                                                                                                                                                                                                           |
| E8       | now: github.com Settings, Applications, Installed GitHub Apps. For each of the five, under Configure, record "Repository permissions" (Administration, Contents) and "Repository access". Also the "Authorized GitHub Apps" and "Authorized OAuth Apps" lists. Again on any organization, under its "Third-party Access", GitHub Apps (DOC18) |

## 12. Notes for the owner

No other document was changed. The proposal, the plan and CLAUDE.md are untouched, and STATUS gains only session 22's entry.

1. **A documentation difference, unresolved** (from revision 1, kept). Two committed documents say that individual users are not a documented bypass category:
   - the blocker-resolution plan's §2.4: "the bypass is by role, since individual users are not a documented bypass category";
   - the proposal's §9.1, item 1, "Why a role": "GitHub's documentation lists roles, teams, GitHub Apps and Dependabot as bypass actors, not individual users".

   The REST schema read on 2026-11-27 lists `User` among `actor_type` values (DOC7), while the UI's eligibility list names no individual users (DOC4). Neither was observed for this repository. This report does not resolve the difference, and neither document is amended. Any change to them is for a later, authorised revision.

2. **Reliability of the documentary evidence.**
   - **Truncated pages (from revision 1, kept).** Three REST pages were too long to read whole: repository rules, the permissions required for GitHub Apps, and those for fine-grained tokens. DOC11, and the per-endpoint permission text, are summary only.
   - **Truncated pages (new).** The organization repository-roles page was also truncated: DOC14's Admin-only rows are summary only.
   - **Change over time.** Pricing and the documentation can change. These readings are as of 2026-11-27.
3. **The owner's observations** are recorded as reported, and were not re-observed by this session, which cannot open the pages concerned.
4. **No secret was handled.**

## 13. Changes

**Revision 1 to revision 2:**

| Change                                                                                                                                  | Why                                                                            | Where  |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------ |
| The owner's observations OW1 to OW5 added, and mapped to E1, E2, E6 and E8                                                              | the owner's inspection, reported 2026-11-27                                    | §2, §5 |
| E1 unresolved → satisfied; E2 unresolved → failed, for this repository (corrected in revision 3); E8 unresolved, now in part obtained   | OW1, OW3, OW5                                                                  | §5     |
| A fourth kind of statement, owner-observed, and the status definitions                                                                  | to keep owner-reported facts apart from session observations and documentation | §1     |
| The finding that the current repository cannot enforce the rulesets; D7 triggered by the plan's §2.3                                    | OW3                                                                            | §7     |
| The personal-repository approach: "not established, and not shown viable" → not viable on GitHub Free; no evidence of any personal plan | OW1, OW3                                                                       | §7     |
| The organization route assessed, its unsolved bypass points, and its consequences for the proposal                                      | DOC13 to DOC20                                                                 | §8     |
| OB13: the tracked files naming the account                                                                                              | the constant's dependence on the account                                       | §3     |
| Recommended next decisions                                                                                                              | the owner's request                                                            | §10    |
| The truncated organization-roles page added to the limitations                                                                          | DOC14                                                                          | §12    |

**Revision 2 to revision 3:**

| Change                                                                                                                                               | Why                              | Where                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | -------------------------------- |
| E2 failed → unresolved: the editor's capability to create and activate a tag ruleset was not inspected                                               | the owner's review of revision 2 | §5, the summary, §6, §11         |
| B1 recorded separately: failed, for the current repository, because the required enforcement is unavailable. The enforcement conclusion is unchanged | the owner's review; OW3          | the header, §1, §5, §7, §10, §11 |
| OW6 added: the Rulesets page is accessible, and "New ruleset" is available                                                                           | the owner's review               | §2                               |
| §7's statement on tag refs narrowed: no G3 ruleset provides that protection, and no other mechanism was inspected                                    | the owner's review               | §7                               |
| The status definitions: E items and B1 classified separately                                                                                         | the owner's review               | §1                               |

**Stop.** Revision 3 was prepared with no commit. On the owner's approval, it was committed with STATUS session 22. D7 and D9 are not decided, and D2, D8, D10, the independent review and O1 are not begun.
