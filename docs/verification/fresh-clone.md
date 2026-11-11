# The gate from a fresh clone

Clones the repository, installs every package again into an empty pnpm store, and runs `pnpm check` and the tests of each Vitest project. It can also run the whole suite several more times and count the tests of each run by their state, and run the flows of [flows.md](flows.md) in the clone.

See [README.md](README.md) for how to copy the script out and run it.

## `fresh-clone.sh`

```bash
#!/usr/bin/env bash
# The complete gate from a fresh clone with a cold package store:
#   fresh-clone.sh <repository> <work directory>
#
# Clones the repository's current commit into the work directory, which must
# be empty or not exist, and installs from the lockfile into an empty pnpm
# store, so that every package is downloaded again. Then it runs `pnpm check`
# and the tests of each Vitest project.
#   RUNS=<n>   then runs the whole suite n more times and counts the tests of
#              each run by their state (python3 is needed for the counting).
#   FLOWS=1    then runs flows.sh in the clone.
# A summary is written to <work directory>/summary.log and printed. It exits
# 1 if any step failed.
set -uo pipefail

USAGE="usage: fresh-clone.sh <repository> <work directory>"
SOURCE="$(cd "${1:?$USAGE}" && pwd)"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "${2:?$USAGE}"
WORK="$(cd "$2" && pwd)"
if [[ -n "$(ls -A "$WORK")" ]]; then
  echo "$WORK is not empty." >&2
  exit 2
fi
CLONE="$WORK/clone"; STORE="$WORK/store"; LOG="$WORK/summary.log"
failed=0
plain() { sed 's/\x1b\[[0-9;]*m//g' "$@"; }
# Writes "<what>: exit <code>" to the summary, and remembers a failure.
result() { echo "$1: exit $2" >>"$LOG"; if [[ "$2" != 0 ]]; then failed=1; fi; }

git clone -q "$SOURCE" "$CLONE" || exit 1
cd "$CLONE" || exit 1
echo "== $(git log --format='%h %s' -1)" >"$LOG"
echo "node $(node --version), pnpm $(pnpm --version)" >>"$LOG"

pnpm install --frozen-lockfile --store-dir "$STORE" >"$WORK/install.log" 2>&1
result "pnpm install --frozen-lockfile (cold store)" $?
plain "$WORK/install.log" | grep -E "Progress: resolved [0-9]+, reused [0-9]+, downloaded [0-9]+, added [0-9]+, done" >>"$LOG"
git status --short | sed 's/^/changed by install: /' >>"$LOG"

pnpm check >"$WORK/check.log" 2>&1
result "pnpm check" $?
plain "$WORK/check.log" | grep -E "Test Files|Tests |violations|All matched files" >>"$LOG"

project() {
  local name="$1"; shift
  npx vitest run "$@" >"$WORK/vitest-$name.log" 2>&1
  result "vitest run $*" $?
  plain "$WORK/vitest-$name.log" | grep -E "Test Files|Tests " >>"$LOG"
}
project unit --project unit
project dom --project dom
project integration --project integration
project e2e --project integration apps/command-centre/e2e

for run in $(seq 1 "${RUNS:-0}"); do
  npx vitest run --reporter=json --outputFile="$WORK/run-$run.json" >"$WORK/run-$run.log" 2>&1
  result "complete run $run" $?
  python3 - "$WORK/run-$run.json" >>"$LOG" <<'PY'
import json, sys
r = json.load(open(sys.argv[1]))
print(f"  {len(r['testResults'])} files, {r['numTotalTests']} tests: {r['numPassedTests']} passed, {r['numFailedTests']} failed, "
      f"{r['numPendingTests']} skipped or pending, {r['numTodoTests']} to do; {r['numFailedTestSuites']} suites failed")
PY
done

if [[ "${FLOWS:-0}" == 1 ]]; then
  echo "== the documented flows, by hand, in Chromium" >>"$LOG"
  bash "$HERE/flows.sh" "$CLONE" >"$WORK/flows.log" 2>&1
  result "flows" $?
  plain "$WORK/flows.log" >>"$LOG"
fi

git status --short | sed 's/^/left behind: /' >>"$LOG"
if grep -q -E "^(changed by install|left behind): " "$LOG"; then failed=1; fi
echo "== finished: $([[ $failed == 0 ]] && echo "every step passed" || echo "FAILED")" >>"$LOG"
cat "$LOG"
exit "$failed"
```
