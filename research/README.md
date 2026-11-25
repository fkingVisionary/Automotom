# research

Research material kept in the repository: frozen reference bundles, and the files of environment A's first research instrument (R-A1). Nothing here is code that the product runs. The research engine itself is `modules/research`; this directory holds what it is checked against and what it produced.

## frozen/

Frozen research bundles, preserved byte for byte as their authors produced them. **Never edit, regenerate, reformat, normalise or replace a file here.** A correction is a new bundle beside the old one, never a change to it.

The repository keeps them unchanged by construction:

- `.gitattributes` turns off line-ending normalisation under `research/frozen/` (R1/R2's CSV files end their lines with CR LF);
- `.gitignore` keeps their run logs, which `*.log` would otherwise drop;
- Prettier and ESLint ignore the directory.

### recalibration-r1-r2

The frozen bundle of research R1 (multiplicity under the qualification gate, 74 cells) and R2 (the loss bound), authorised by the supervisor on 18 November 2026. Preserved here on 2026-11-24, on the owner's authorization of that day.

| What                       | Value                                                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Directory                  | `research/frozen/recalibration-r1-r2/`: 80 files and their manifest, as produced                                        |
| Manifest                   | `MANIFEST.sha256`, sha256 `4a61bb89f6880eb6a89b05565917070d029bf4e4da74dabb37a57104196b6f77`                            |
| Archive of the same bundle | `research/frozen/recalibration-r1-r2.tar.gz`, sha256 `3cfcc85712fe3f9f87ce7ce67bd5701c3cdb417afae41edcd012d06ec45c515e` |

To verify, from the repository root:

```sh
(cd research/frozen/recalibration-r1-r2 && sha256sum -c MANIFEST.sha256)   # 80 lines, each "OK"
sha256sum research/frozen/recalibration-r1-r2/MANIFEST.sha256 research/frozen/recalibration-r1-r2.tar.gz   # compare with the table
```

The bundle is a read-only reference for the research engine of environment A (`modules/research`): its constants, its e-process code and its frozen outputs are what the engine is checked against. Nothing reads it at run time.

## r-a1/

The files of R-A1, environment A's first research instrument, authorised by the owner on 2026-11-24: one seeded research agent of R1's strategy library at a time, the validation of its e-process against Appendix A.3, and its run record. It is not the Stage 1 reference model or the Stage 2 simulator, its agents run one at a time, and nothing in it is a reproduction of R1. `NOTES.md` records corrections and disclosures, among them that the reference vectors were exported by running R1's own batch code over 81 synthetic agents at once. A research qualification carries no authority, eligibility or claim on capital.

| Path                 | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preregistration/`   | The validation's configuration (`validation-config.json`), the first agent's specification (`demo-agent.json`) and their explanation (`PREREGISTRATION.md`), hashed in `PREREGISTRATION.sha256` before anything ran (`8caf5b3`). Never edited: a change is a new, separately registered file.                                                                                                                                                                                     |
| `NOTES.md`           | Corrections and disclosures made after the registration, and the pre-registered diagnostics beside the validation's result. Written by hand; it changes no registered or produced file.                                                                                                                                                                                                                                                                                           |
| `reference/`         | `reference-vectors.json`: what the frozen R1/R2 code itself computes on fixed inputs (81 agents, 56 paths), which `modules/research/src/engine/reference.research.test.ts` checks exactly, in the research tier. Its hash is registered. These vectors come from a recorded scope deviation (HSD-4): retained for diagnostics and historical comparison only, not authoritative validation evidence and not an ordinary regression fixture (the owner's decisions of 2026-11-25). |
| `tools/`             | Python, run as `python3 -I -B` so that no bytecode is written into the frozen bundle: the exporter of the reference vectors (registered, unchanged), an independent `rng-v1`, `crosscheck_agent.py`, which checks a complete run record against the frozen `code/r1_run.py` without the TypeScript engine, and `check_vectors_per_agent.py` (see `NOTES.md`).                                                                                                                     |
| `ledger/`            | `completed-runs.sha256`: the completed registrations, each with every seed it names and every file its run made, with their hashes. A copy of it is also a constant of `modules/research/src/commands.ts`, and the ledger must hold every entry of that constant unchanged.                                                                                                                                                                                                       |
| `results/`           | The validation's result, as `pnpm research:validate-a3` wrote it on its one run, at `c7a16d4` (committed in `f4a50bf`): PASS.                                                                                                                                                                                                                                                                                                                                                     |
| `runs/RA1-0001.json` | The first research agent's run record, as `pnpm research:run-agent` wrote it on its one run, at `f4a50bf` (committed in `dbe2a6f`). `pnpm research:replay research/r-a1/runs/RA1-0001.json` recomputes it from its specification and verifies the pre-registration it names.                                                                                                                                                                                                      |

**A registered workload runs only when it is requested with its registration hash, and a completed registration never runs again** (CLAUDE.md, Safety constraints). `validate-a3` reads the ledger before anything else, and `run-agent` as soon as the specification is parsed: a missing, malformed or incomplete ledger fails explicitly, and a completed registration is refused whatever its arguments say, naming any of its files that is missing or changed. `validate-a3` also refuses a configuration whose rows use a completed registration's seed. `replay` does not read the ledger or take the flag: see `docs/STATUS.md`, session 14. Otherwise, `validate-a3`, and `run-agent` for a specification under `preregistration/` or with a seed that a registered file names, compute nothing without `--authorised-registration <sha256>`, the registered file's hash. `validate-a3` takes no `--out`.

Prettier leaves the registered and produced files (`preregistration/`, `reference/`, `results/`, `runs/`) as written. To verify, from the repository root:

```sh
(cd research/r-a1 && sha256sum -c preregistration/PREREGISTRATION.sha256)   # 4 lines, each "OK"
pnpm research:replay research/r-a1/runs/RA1-0001.json                        # "Identical: 756 days replayed ..."
python3 -I -B research/r-a1/tools/crosscheck_agent.py research/r-a1/runs/RA1-0001.json   # "agree": true
python3 -I -B research/r-a1/tools/check_vectors_per_agent.py                             # 81 of 81 identical
```
