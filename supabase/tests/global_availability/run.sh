#!/usr/bin/env bash
# Global availability harness. Same safety rules as ../age_policy/run.sh: a dedicated local Unix socket server only,
# a throwaway database with a marker comment, nothing hosted, no network.
# Build 1: all repository migrations. The checks must all pass.
# Build 2: the same checks on the migrations WITHOUT 20261226230000. The country checks must fail there, which proves the
#          checks can see the old allowlist behaviour.
set -uo pipefail
cd "$(dirname "$0")"
AP="../age_policy"
DB=global_avail_test
MARKER=global_avail_harness_disposable
ERR=$(mktemp); trap 'rm -f "$ERR"' EXIT
die() { echo "ERROR ($1): $2" >&2; exit "$1"; }
refuse() { echo "REFUSED: $1" >&2; exit 2; }
for v in PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR; do [ -z "${!v:-}" ] || refuse "$v is set"; done
export PGHOST="${PGHOST:-/tmp/pgtest}" PGPORT="${PGPORT:-54329}" PGUSER="${PGUSER:-postgres}"
case "$PGHOST" in /*) ;; *) refuse "PGHOST must be an absolute Unix socket directory";; esac
case "${PGHOST%/}" in ""|/tmp|/var/tmp|/var/run|/run|/var/run/postgresql|/run/postgresql|/var/lib/postgresql) refuse "PGHOST is a shared system directory";; esac
[ -S "$PGHOST/.s.PGSQL.$PGPORT" ] || refuse "no Unix socket at $PGHOST port $PGPORT"
PSQL=(psql -X -w -h "$PGHOST" -p "$PGPORT" -U "$PGUSER")
INFO=$("${PSQL[@]}" -d postgres -At -F '|' -v ON_ERROR_STOP=1 -c "select inet_server_addr() is null, (select count(*) from pg_roles where rolname in ('supabase_admin','supabase_auth_admin','authenticator','pgbouncer')), (select count(*) from pg_database where datname='$DB'), coalesce((select shobj_description(oid,'pg_database') from pg_database where datname='$DB'),'')" 2>"$ERR") || { cat "$ERR" >&2; refuse "cannot connect"; }
IFS='|' read -r SOCK SUPA EXISTS MARK <<< "$INFO"
[ "$SOCK" = "t" ] || refuse "not a Unix socket connection"
[ "$SUPA" = "0" ] || refuse "looks like a hosted Supabase server"
if [ "$EXISTS" != "0" ] && [ "$MARK" != "$MARKER" ]; then refuse "database $DB exists and is not marked disposable"; fi
MIG="../../migrations"
NEW="$MIG/20261226230000_global_availability.sql"
[ -f "$NEW" ] || die 4 "missing $NEW"

run_sql() { local f="$1" tmp rc; tmp=$(mktemp); sed 's/^\\set ON_ERROR_STOP 0[[:space:]]*$/-- runner enforces ON_ERROR_STOP=1/' "$f" > "$tmp"
  "${PSQL[@]}" -v ON_ERROR_STOP=1 -q -d "$DB" -o /dev/null -f "$tmp" 2>"$ERR"; rc=$?; rm -f "$tmp"
  if [ "$rc" -ne 0 ] || grep -q 'ERROR:' "$ERR"; then echo "FAILED TO EXECUTE: $f" >&2; sed -n '1,10p' "$ERR" >&2; exit 4; fi; }
q() { "${PSQL[@]}" -d "$DB" -At -F '|' -v ON_ERROR_STOP=1 -c "$1" 2>"$ERR" || { cat "$ERR" >&2; die 4 "query failed: $1"; }; }
build() { # $1 = "new" to include the global availability migration
  "${PSQL[@]}" -d postgres -v ON_ERROR_STOP=1 -q -c "drop database if exists $DB" -c "create database $DB" -c "comment on database $DB is '$MARKER'" >/dev/null 2>"$ERR" || { cat "$ERR" >&2; die 3 "cannot create $DB"; }
  run_sql "$AP/00_stub.sql"
  for f in "$AP"/original_defs/*.sql; do run_sql "$f"; done
  run_sql "$AP/02_prod_acl.sql"; run_sql "$AP/01_seed.sql"
  for f in 20261218100000_age_policy_foundation 20261218100100_age_policy_enforcement 20261219100000_age_policy_fail_closed 20261224120000_scheduler_context_user_id; do run_sql "$MIG/$f.sql"; done
  [ "$1" = "new" ] && run_sql "$NEW"
  run_sql "$AP/10_helpers.sql"
}
EXPECTED=0
echo "== build 1: repository migrations including 20261226230000_global_availability =="
build new
run_sql 10_tests_global.sql
TOTAL=$(q "select count(*) from public.t_results"); FAILED=$(q "select count(*) from public.t_results where not ok")
q "select name || ' | ' || case when ok then 'PASS' else 'FAIL ' || detail end from public.t_results order by n"
echo "checks: $TOTAL, failed: $FAILED"
[ "$TOTAL" = "46" ] || die 5 "expected 46 checks, got $TOTAL"
RC=0; [ "$FAILED" = "0" ] || RC=1

echo
echo "== build 2: the same checks WITHOUT the new migration (they must fail where the old allowlist blocked people) =="
"${PSQL[@]}" -d postgres -v ON_ERROR_STOP=1 -q -c "drop database if exists $DB" >/dev/null 2>&1
build old
"${PSQL[@]}" -v ON_ERROR_STOP=0 -q -d "$DB" -o /dev/null -f 10_tests_global.sql 2>/dev/null
OLDFAIL=$(q "select count(*) from public.t_results where not ok")
q "select 'old behaviour detected by: ' || name from public.t_results where not ok and (name like 'H1 %' or name like 'K1 %' or name like 'K13 %') order by n"
echo "checks that detect the old allowlist: $OLDFAIL failed on the old migrations"
DET=$(q "select count(*) from public.t_results where not ok and (name like 'H1 %' or name like 'H2 %' or name like 'H3 %' or name like 'K1 %' or name like 'K13 %')")
[ "$DET" = "5" ] || { echo "the checks did not detect the old behaviour in the 5 expected places (got $DET)" >&2; RC=1; }
echo
echo "== build 3: repair of accounts created under the old allowlist (old migrations, then the new migration, then the maintenance script twice) =="
build old
run_sql 20_tests_repair.sql
run_sql "$NEW"
run_sql ../../maintenance/20261226_backfill_records_for_blocked_signups.sql
run_sql ../../maintenance/20261226_backfill_records_for_blocked_signups.sql
run_sql 30_tests_repair_after.sql
RTOT=$(q "select count(*) from public.t_results"); RFAIL=$(q "select count(*) from public.t_results where not ok")
q "select name || ' | ' || case when ok then 'PASS' else 'FAIL ' || detail end from public.t_results order by n"
echo "checks: $RTOT, failed: $RFAIL"
[ "$RTOT" = "7" ] || die 5 "expected 7 repair checks, got $RTOT"
[ "$RFAIL" = "0" ] || RC=1
"${PSQL[@]}" -d postgres -q -c "drop database if exists $DB" >/dev/null 2>&1
[ "$RC" = "0" ] && echo "ALL GLOBAL AVAILABILITY CHECKS PASSED" || echo "SOME CHECKS FAILED"
exit "$RC"
