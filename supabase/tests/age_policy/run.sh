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

echo
echo "== build 3: mutation proof (the main RLS gate is REMOVED from a copy of the migration) =="
# The harness must notice. We strip every "create policy age_policy_gate" statement from a temporary copy of the
# enforcement migration and rebuild. Scenarios X01 to X04 must FAIL. The real migration files are never edited.
MUT=$(mktemp -d)
cp "$MIG"/20261218100000_age_policy_foundation.sql "$MUT"/
python3 - "$MIG/20261218100100_age_policy_enforcement.sql" "$MUT/20261218100100_age_policy_enforcement.sql" <<'PY'
import re, sys
s = open(sys.argv[1]).read()
n = len(re.findall(r"create policy age_policy_gate on [^;]*;", s))
open(sys.argv[2], "w").write(re.sub(r"create policy age_policy_gate on [^;]*;", "", s))
print("removed %d gate policies from the temporary copy" % n)
PY
MIG_REAL="$MIG"; MIG="$MUT"; build; MIG="$MIG_REAL"
psql -d $DB -q -o /dev/null -f 70_scenarios.sql 2>/dev/null
MFAIL=$($Q -c "select count(*) from public.t_scn where id in ('X01','X02','X03','X04') and expected is distinct from actual")
$Q -c "select id || ' | expected ' || expected || ' | actual ' || actual || ' | ' || case when expected = actual then 'PASS' else 'FAIL (gate removal detected)' end from public.t_scn where id like 'X0%' order by n"
rm -rf "$MUT"
MUT_OK=0; [ "$MFAIL" = "4" ] && MUT_OK=1
echo "mutation check: gate removal made $MFAIL of 4 gate scenarios fail (need 4): $([ $MUT_OK = 1 ] && echo PASS || echo FAIL)"
MUT_FAILS=$((1 - MUT_OK))

echo
echo "TOTAL: $((TOTAL + STOT + 1)) checks (regression $TOTAL, scenarios $STOT, mutation proof 1), $((FAILS + SFAIL + MUT_FAILS)) failures"
[ "$((FAILS + SFAIL + MUT_FAILS))" = "0" ] && [ "$STOT" -gt 0 ]
