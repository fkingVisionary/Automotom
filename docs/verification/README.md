# Hand-run verification

Checks that were run by hand to verify P0-007, and again for the visual redesign that followed it, kept so that they can be repeated and built on. They are not part of `pnpm check`, of any package or of the build.

Each script is kept as text in a Markdown file. Nothing in this directory is code that the repository's tools build, lint or run, and nothing in the repository depends on it. Turning the scripts into maintained tools or CI jobs is an open item: see "Carried forward" in [STATUS.md](../STATUS.md).

## What is here

| Document                                 | Script                         | What it checks                                                                                                                                                                                                                                                                                                                                                                       | What it adds to the gate                                                                                                                                                               |
| ---------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [fresh-clone.md](fresh-clone.md)         | `fresh-clone.sh`               | That a fresh clone installs from the lockfile with an empty package store and passes `pnpm check`. Optionally, that several more complete runs of the tests all pass, with no test skipped.                                                                                                                                                                                          | The gate itself, with nothing left over from earlier work: no installed packages, no build output, no package store.                                                                   |
| [flows.md](flows.md)                     | `flows.sh`, `walk-through.mjs` | The command centre started with the documented commands (`pnpm dev` and `pnpm dev:command-centre`; then `pnpm build`, the built API and the preview server), against a real PostgreSQL, and used in Chromium: signing in with the keyboard, the session cookie, CSRF, the Content-Security-Policy and its enforcement, expiry, an outage of the database, a frozen API, signing out. | The end-to-end tests start the same code through their own harness. This uses the commands a person would type, and stops and freezes real processes.                                  |
| [flows.md](flows.md)                     | `accessibility.mjs`            | In the production build, in the light and the dark colour scheme: the contrast of all text and of the boundaries of text fields, focus rings, the size of controls, sideways scrolling in a narrow window, and the structure of each screen.                                                                                                                                         | `e2e/accessibility` measures contrast and width on six screens and the warning before a session ends. This also covers the screens of an outage, focus rings and the size of controls. |
| [mutations.md](mutations.md)             | `mutations.py`                 | That the tests notice defects: it plants each of 144 defects in turn and records the test that fails.                                                                                                                                                                                                                                                                                | Evidence that the tests can fail for the right reason. Nothing in the gate measures that.                                                                                              |
| [port-experiment.md](port-experiment.md) | `port-experiment.mjs`          | Why test servers use ports of their own.                                                                                                                                                                                                                                                                                                                                             | A record of the reason for `freePort()`. It checks nothing in the repository.                                                                                                          |

The results of the runs are in the session log of [STATUS.md](../STATUS.md): for P0-007 in session 5, and for the visual redesign in session 6.

## Copying the scripts out

Each script is one block under a heading with its file name. This writes them all to a directory:

```sh
python3 - /tmp/ecosystem-verification docs/verification/*.md <<'PY'
import pathlib, re, sys

fence = "`" * 3
block = re.compile(r"^## `([^`\n]+)`\n\n" + fence + r"\w*\n(.*?)\n" + fence + "$", re.DOTALL | re.MULTILINE)
target = pathlib.Path(sys.argv[1])
target.mkdir(parents=True, exist_ok=True)
for document in sys.argv[2:]:
    for name, body in block.findall(pathlib.Path(document).read_text()):
        (target / name).write_text(body + "\n")
        print(name)
PY
```

## Running them

They need what the repository needs (Node.js and pnpm), and also bash, python3, curl, PostgreSQL 16 with `pg_config` on the `PATH`, and Playwright's Chromium. When they run as root, as in the cloud development environment, PostgreSQL's tools run as the `postgres` user.

```sh
# The gate from a fresh clone of what is committed, five more complete runs, and the flows:
RUNS=5 FLOWS=1 bash /tmp/ecosystem-verification/fresh-clone.sh . /tmp/ecosystem-fresh

# Only the flows, in a clone that is installed:
bash /tmp/ecosystem-verification/flows.sh /tmp/ecosystem-fresh/clone

# Mutation checks, in a clone made for them: all, or the ones named.
git clone . /tmp/ecosystem-mutations && (cd /tmp/ecosystem-mutations && pnpm install --frozen-lockfile)
MUTATE_ROOT=/tmp/ecosystem-mutations MUTATE_RECORD=/tmp/mutations.json python3 /tmp/ecosystem-verification/mutations.py
MUTATE_ROOT=/tmp/ecosystem-mutations python3 /tmp/ecosystem-verification/mutations.py S29 X10b

node /tmp/ecosystem-verification/port-experiment.mjs
```

## Before running them

- **Use a clone made for the purpose.** `flows.sh` writes and removes `.env` in the checkout it is given and stops that checkout's API and Vite processes; it refuses to start if `.env` exists. `mutations.py` plants defects in the files of `MUTATE_ROOT`; it refuses a clone that has changes of its own. Neither belongs in a checkout that someone is working in.
- **`flows.sh` uses fixed ports:** 3000 and 5173, as the READMEs do, and 25447 for PostgreSQL (`PG_PORT` changes it).
- **They take time.** The gate from a fresh clone takes about five minutes, the flows about three, and all 144 mutations about 30.
- **`mutations.py` goes out of date with the code.** A defect is a text in a file and its replacement. When that text changes, the entry is reported as "PATTERN NOT FOUND" and has to be brought up to date. It is never counted as caught.
- **No credential is stored in these files.** `flows.sh` creates a supervisor account for each run, with a password made for that run, in a database that it deletes afterwards.
- **They were written for one environment.** They ran in the cloud development environment (Linux, as root, PostgreSQL 16 from the system's packages). Elsewhere they may need small changes.
