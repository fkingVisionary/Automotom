# Decision support

These are decision-support documents for the Evolutionary Economic Agent Ecosystem (EAE). They decide nothing and authorize nothing. The working versions are Claude Docs. The files here are exports kept for the record.

| File                                              | Contents                                                                                                 | Claude Doc revision | SHA-256                                                            |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------ |
| `NEXT_DECISION_PACKAGE.md`                        | The Next Decision Package as first written, kept unchanged                                               | 9                   | `20a1c8443f9b80e564dbdebb51cc87037facf05f7aa7465e66f016f1366babfe` |
| `NEXT_DECISION_PACKAGE.rev35.md`                  | The Next Decision Package, corrected                                                                     | 35                  | `c216ec0331de675be8b4b9dd67c345d3af21cd70f2f69eb52e1b0891f5d63db7` |
| `NEXT_DECISION_PACKAGE.rev09-to-rev35.changes.md` | What changed between revisions 9 and 35                                                                  | Not an export       | Not applicable                                                     |
| `D-02_OWNER_DECISION_BRIEF.rev91.md`              | The D-02 Owner Decision Brief, for owner review                                                          | 91                  | `07fc486c98ac5254466448d5acb123eed1d3744c2f19332202439ada7603e5e0` |
| `POST-M5A-ROADMAP.md`                             | EAE after M5 Phase A: the roadmap and the proposed next milestone, for the owner's decision (2026-11-29) | Not an export       | Not applicable                                                     |

The `.revNN.md` files are byte-for-byte copies of the Claude Docs Markdown exports, so their SHA-256 can be checked against a fresh export. For that reason they are excluded from Prettier.

## Validation status

Recorded on 19 November 2026:

- Prettier passed across the repository.
- ESLint failed. All 10,682 reported errors were in two leftover agent worktree copies under `.claude/worktrees/`, and no lint problem was found elsewhere.
- The full `pnpm check` was not completed, so the repository has not passed full validation with these files.
