#!/usr/bin/env bash
# Round-4 review, second batch (run after the first batch has finished; one heavy process at a time).
# 1. Two governance/comparison mutations (TMPDIR under the output directory).
# 2. The PostgreSQL probe q5 and the four boundary mutations, with TMPDIR unset (the throwaway server
#    must be readable by the postgres user).
# Run:  bash run-batch2.sh <work tree p0-013 dir> <output dir>
set -u
W="$1"; P4="$2"
cd "$W" || exit 1
TMPDIR="$P4/tmp" node review/probes-4/my-mutations-r4.ts my4-human-refutation-of-computation-ignored my4-bridge-a32-without-standing-value > "$P4/my-mutations-r4.gov2.out.txt" 2>&1
echo "exit $?" >> "$P4/my-mutations-r4.gov2.out.txt"
env -u TMPDIR node --test --test-concurrency=1 review/probes-4/q5-pg-boundary.test.ts > "$P4/q5-pg-boundary.out.txt" 2>&1
echo "exit $?" >> "$P4/q5-pg-boundary.out.txt"
env -u TMPDIR node review/probes-4/my-mutations-r4.ts my4-pg-graph-no-citations-of-inputs my4-pg-approve-no-share-lock my4-pg-reassign-no-share-lock my4-pg-replay-not-absorbed > "$P4/my-mutations-r4.pg.out.txt" 2>&1
echo "exit $?" >> "$P4/my-mutations-r4.pg.out.txt"
