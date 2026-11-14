#!/usr/bin/env bash
# The final mutation run of round 4, on a snapshot of one commit: run-mutations.sh <commit>
#   0. every test set that a mutation runs, unmutated (baseline.ts): must pass, or a catch means nothing
#   A. the suite's non-PostgreSQL mutations (two halves in parallel), TMPDIR in the scratch directory
#   R. the last reviewer's governance mutations
#   B. the suite's boundary (PostgreSQL) mutations, alone, TMPDIR unset
#   P. the last reviewer's boundary mutations, TMPDIR unset
#   Z. the baseline again, after everything
set -uo pipefail
SP=/tmp/claude-0/-home-user-Automotom/b08e373a-71e4-5f6f-8b23-6df919d36ad0/scratchpad
R=$SP/r4verify; C=${1:?commit}
SNAP=$R/snap-$C; rm -rf "$SNAP"; mkdir -p "$SNAP"
git -C /home/user/Automotom archive "$C" reference-models/p0-013 | tar -x -C "$SNAP"
M=$SNAP/reference-models/p0-013
ln -s /home/user/Automotom/reference-models/p0-013/node_modules "$M/node_modules"
cd "$M"
LOG=$R/mut-$C.log; echo "snapshot of $C at $(date -u +%FT%TZ)" > "$LOG"
node scripts/mutate-verifier.ts --check >> "$LOG" 2>&1; echo "check exit $?" >> "$LOG"
# The ids, by family: the boundary's (PostgreSQL) and the rest (split into two halves).
node --input-type=module -e '
const root = process.cwd() + "/";
const fams = ["governance", "oracle2", "round4", "review2", "postgres"];
const all = [];
for (const f of fams) { const mod = await import(root + "scripts/mutations/" + f + ".ts"); for (const k of Object.keys(mod)) if (Array.isArray(mod[k])) all.push(...mod[k].map((x) => ({ ...x, fam: f }))); }
const pg = all.filter((x) => x.fam === "postgres").map((x) => x.id);
const rest = all.filter((x) => x.fam !== "postgres").map((x) => x.id);
const fs = await import("node:fs");
const out = process.argv[1];
fs.writeFileSync(out + "/ids-pg.txt", pg.join(" "));
fs.writeFileSync(out + "/ids-a.txt", rest.filter((_, i) => i % 2 === 0).join(" "));
fs.writeFileSync(out + "/ids-b.txt", rest.filter((_, i) => i % 2 === 1).join(" "));
console.log("ids: pg", pg.length, "rest", rest.length);
' "$R" >> "$LOG" 2>&1
mkdir -p "$R/gov-tmp"

START=$(date +%s)
TMPDIR=$R/gov-tmp node "$R/baseline.ts" "$M" rest > "$R/base0-rest-$C.out" 2>&1; echo "exit $?" >> "$R/base0-rest-$C.out"
env -u TMPDIR node "$R/baseline.ts" "$M" pg > "$R/base0-pg-$C.out" 2>&1; echo "exit $?" >> "$R/base0-pg-$C.out"
echo "phase 0 (baseline) done in $(( $(date +%s) - START )) s: $(tail -2 "$R/base0-rest-$C.out" | tr '\n' ' ') / $(tail -2 "$R/base0-pg-$C.out" | tr '\n' ' ')" >> "$LOG"

START=$(date +%s)
( TMPDIR=$R/gov-tmp node scripts/mutate-verifier.ts $(cat "$R/ids-a.txt") > "$R/mut-a-$C.out" 2>&1; echo "exit $?" >> "$R/mut-a-$C.out" ) &
( TMPDIR=$R/gov-tmp node scripts/mutate-verifier.ts $(cat "$R/ids-b.txt") > "$R/mut-b-$C.out" 2>&1; echo "exit $?" >> "$R/mut-b-$C.out" ) &
wait
echo "phase A (non-PostgreSQL) done in $(( $(date +%s) - START )) s" >> "$LOG"

REVCHECK=$(node review/probes-3/my-mutations-r3.ts --check 2>&1)
echo "reviewer's check: $(echo "$REVCHECK" | tail -1)" >> "$LOG"
STALE=$(echo "$REVCHECK" | grep "occurs" | sed 's/:.*//' | tr '\n' '|')
echo "reviewer's mutations whose text no longer occurs: ${STALE:-none}" >> "$LOG"
GOVIDS=$(grep -o 'id: "my-[a-z0-9-]*"' review/probes-3/my-mutations-r3.ts | grep -v "my-pg-" | sed 's/id: "//;s/"//' | grep -vxE "${STALE%|}" | tr '\n' ' ')
PGIDS=$(grep -o 'id: "my-pg-[a-z0-9-]*"' review/probes-3/my-mutations-r3.ts | sed 's/id: "//;s/"//' | grep -vxE "${STALE%|}" | tr '\n' ' ')
echo "reviewer's governance ids: $GOVIDS" >> "$LOG"; echo "reviewer's boundary ids: $PGIDS" >> "$LOG"
START=$(date +%s)
TMPDIR=$R/gov-tmp node review/probes-3/my-mutations-r3.ts $GOVIDS > "$R/rev-gov-$C.out" 2>&1; echo "exit $?" >> "$R/rev-gov-$C.out"
echo "phase R (reviewer's governance mutations) done in $(( $(date +%s) - START )) s" >> "$LOG"

START=$(date +%s)
env -u TMPDIR node scripts/mutate-verifier.ts $(cat "$R/ids-pg.txt") > "$R/mut-pg-$C.out" 2>&1; echo "exit $?" >> "$R/mut-pg-$C.out"
echo "phase B (boundary) done in $(( $(date +%s) - START )) s" >> "$LOG"
START=$(date +%s)
env -u TMPDIR node review/probes-3/my-mutations-r3.ts $PGIDS > "$R/rev-pg-$C.out" 2>&1; echo "exit $?" >> "$R/rev-pg-$C.out"
echo "phase P (reviewer's boundary mutations) done in $(( $(date +%s) - START )) s" >> "$LOG"

START=$(date +%s)
TMPDIR=$R/gov-tmp node "$R/baseline.ts" "$M" rest > "$R/baseZ-rest-$C.out" 2>&1; echo "exit $?" >> "$R/baseZ-rest-$C.out"
env -u TMPDIR node "$R/baseline.ts" "$M" pg > "$R/baseZ-pg-$C.out" 2>&1; echo "exit $?" >> "$R/baseZ-pg-$C.out"
echo "phase Z (baseline again) done in $(( $(date +%s) - START )) s at $(date -u +%FT%TZ): $(tail -2 "$R/baseZ-rest-$C.out" | tr '\n' ' ') / $(tail -2 "$R/baseZ-pg-$C.out" | tr '\n' ' ')" >> "$LOG"
