#!/bin/bash
# Age policy test harness. Runs ONLY against a disposable local Postgres 14+ (never Supabase).
#
#   PGHOST=/tmp/pgtest PGPORT=54329 PGUSER=postgres ./run.sh
#
# What it does: builds a throwaway database "age_policy_test" from stand-ins for the Supabase pieces (00_stub.sql),
# the ORIGINAL pre-migration functions (original_defs/), seed accounts (01_seed.sql), and the two real migrations
# from ../../migrations. Then it runs the suites and prints a pass/fail report. Exit code 1 if anything fails.
# No auth.users row, no network, no production data. Nothing depends on a rollback: the whole database is dropped.
set -u
cd "$(dirname "$0")"
export PGHOST="${PGHOST:-/tmp/pgtest}" PGPORT="${PGPORT:-54329}" PGUSER="${PGUSER:-postgres}"
DB=age_policy_test
MIG="${MIG:-../../migrations}"

# Safety: refuse anything that is not a local server.
case "$PGHOST" in
  /*|localhost|127.0.0.1) ;;
  *) echo "REFUSING: PGHOST=$PGHOST is not a local server. This harness must never run against a hosted database."; exit 2;;
esac
if [ -n "${PGPASSWORD:-}" ] && echo "$PGHOST" | grep -qi supabase; then echo "REFUSING: looks like Supabase"; exit 2; fi

P="psql -v ON_ERROR_STOP=1 -q"
build() {
  $P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null || exit 3
  $P -d $DB -f 00_stub.sql >/dev/null || exit 3
  for f in original_defs/*.sql; do $P -d $DB -f "$f" >/dev/null || exit 3; done
  $P -d $DB -f 01_seed.sql >/dev/null || exit 3
  $P -d $DB -f $MIG/20261218100000_age_policy_foundation.sql >/dev/null || exit 3
  $P -d $DB -f $MIG/20261218100100_age_policy_enforcement.sql >/dev/null || exit 3
  $P -d $DB -f 10_helpers.sql >/dev/null || exit 3
}
Q="psql -d $DB -q -t -A -F |"

echo "== build 1: regression suites (A to K, 155 checks) =="
build
for f in 20_tests_a.sql 30_tests_b.sql 40_tests_c.sql 50_tests_d.sql 60_tests_e.sql; do psql -d $DB -q -o /dev/null -f $f 2>/tmp/age_policy_err.txt; done
TOTAL=$($Q -c "select count(*) from public.t_results")
FAILS=$($Q -c "select count(*) from public.t_results where not ok")
echo "regression checks: $TOTAL run, $FAILS failed"
$Q -c "select 'FAIL ' || name || ' :: ' || detail from public.t_results where not ok order by n"

echo
echo "== build 2: scenario matrix (fresh database, shipped configuration) =="
build
psql -d $DB -q -o /dev/null -f 70_scenarios.sql 2>/tmp/age_policy_err2.txt
grep -i "error" /tmp/age_policy_err2.txt | head -20
echo "ID | AREA | SCENARIO | EXPECTED | ACTUAL | RESULT"
$Q -c "select id, area, scenario, expected, actual, case when expected = actual then 'PASS' else 'FAIL' end from public.t_scn order by n"
STOT=$($Q -c "select count(*) from public.t_scn")
SFAIL=$($Q -c "select count(*) from public.t_scn where expected is distinct from actual")
echo
echo "scenarios: $STOT run, $SFAIL failed"
echo "TOTAL: $((TOTAL + STOT)) checks, $((FAILS + SFAIL)) failures"
[ "$((FAILS + SFAIL))" = "0" ] && [ "$STOT" -gt 0 ]
