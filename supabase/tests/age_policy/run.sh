#!/bin/bash
# Age policy test harness. Runs ONLY against a disposable PostgreSQL on this machine, reached through a Unix socket.
#
#   PGHOST=/path/to/dedicated/socket/dir PGPORT=54329 PGUSER=postgres ./run.sh
#
# PGHOST must be an absolute directory path (a Unix socket directory). TCP is never accepted, not even localhost or
# 127.0.0.1, because those can be SSH tunnels to a hosted database. Nothing destructive runs until every safety
# check below has passed against the server we are actually connected to.
#
# What it does: builds a throwaway database "age_policy_test" from stand-ins for the Supabase pieces (00_stub.sql),
# the ORIGINAL pre-migration functions (original_defs/), invented seed accounts (01_seed.sql), and the two real
# migrations from ../../migrations (pinned by migrations.sha256). Then it runs the suites and prints a report.
#
# Exit codes: 0 all passed | 1 a check failed | 2 safety refusal | 3 build failed | 4 a SQL file failed to execute
#             5 wrong number of checks ran | 6 migration checksum mismatch | 7 missing tool or setup problem
set -u -o pipefail
cd "$(dirname "$0")"

EXPECTED_REGRESSION=155
EXPECTED_SCENARIOS=108
EXPECTED_MUTATION=4
# Cumulative results after each regression file, in order: 20, 32, 42, 48 and 13 checks per file.
SUITES=(20_tests_a.sql 30_tests_b.sql 40_tests_c.sql 50_tests_d.sql 60_tests_e.sql)
CUMULATIVE=(20 52 94 142 155)

DB=age_policy_test
MARKER=age_policy_harness_disposable
MIG="${MIG:-../../migrations}"
ERR=$(mktemp)
trap 'rm -f "$ERR"' EXIT

refuse() { echo "REFUSING: $*" >&2; exit 2; }
die()    { local code="$1"; shift; echo "HARNESS FAILURE: $*" >&2; exit "$code"; }

# ------------------------------------------------------------------------------------------------
# 1. Safety checks. Nothing below this block that creates or drops anything may run before it ends.
# ------------------------------------------------------------------------------------------------
command -v psql >/dev/null 2>&1 || die 7 "psql not found"
command -v python3 >/dev/null 2>&1 || die 7 "python3 not found (needed to build the mutation copy)"
command -v sha256sum >/dev/null 2>&1 || die 7 "sha256sum not found"

# Settings that could silently point psql somewhere else.
for v in PGHOSTADDR PGSERVICE PGSERVICEFILE PGSYSCONFDIR; do
  [ -z "${!v:-}" ] || refuse "$v is set. This harness only uses an explicit Unix socket directory."
done
while IFS='=' read -r name value; do
  case "$name" in PG*|DATABASE_URL|SUPABASE_DB_URL)
    if printf '%s' "$value" | grep -qiE 'supabase|pooler|amazonaws|\.co(m)?($|[:/])'; then refuse "$name looks like a hosted database"; fi;;
  esac
done < <(env)

export PGHOST="${PGHOST:-/tmp/pgtest}" PGPORT="${PGPORT:-54329}" PGUSER="${PGUSER:-postgres}"

# PGHOST must be an absolute path. Hostnames, localhost, 127.0.0.1 and ::1 are all rejected.
case "$PGHOST" in
  /*) ;;
  *)  refuse "PGHOST=$PGHOST is not an absolute Unix socket directory. TCP connections (including localhost and 127.0.0.1) are never allowed." ;;
esac
case "$PGHOST" in *..*|*\ *|*,*|*\'*|*\"*|*\;*) refuse "PGHOST contains a character that is not allowed" ;; esac
case "$PGPORT" in ''|*[!0-9]*) refuse "PGPORT must be a number" ;; esac
# Dedicated socket directory only. Shared system directories could belong to someone's real server.
case "${PGHOST%/}" in
  ""|/tmp|/var/tmp|/var/run|/run|/var/run/postgresql|/run/postgresql|/var/lib/postgresql)
    refuse "PGHOST=$PGHOST is a shared system directory. Start a dedicated disposable server with its own socket directory." ;;
esac
[ -d "$PGHOST" ] || refuse "socket directory $PGHOST does not exist"
[ -S "$PGHOST/.s.PGSQL.$PGPORT" ] || refuse "no Unix socket $PGHOST/.s.PGSQL.$PGPORT. Is the disposable server running on that port?"

# Every connection below names the socket directory explicitly, ignores ~/.psqlrc and never asks for a password.
PSQL=(psql -X -w -h "$PGHOST" -p "$PGPORT" -U "$PGUSER")

# Verify the server we are really connected to, using read-only queries only.
INFO=$("${PSQL[@]}" -d postgres -At -F '|' -v ON_ERROR_STOP=1 -c "
  select inet_server_addr() is null,
         current_setting('server_version_num')::int >= 140000,
         (select count(*) from pg_roles where rolname in ('supabase_admin','supabase_auth_admin','supabase_storage_admin','supabase_read_only_user','dashboard_user','authenticator','pgbouncer')),
         position(rtrim('$PGHOST', '/') in (select setting from pg_settings where name = 'unix_socket_directories')) > 0,
         (select count(*) from pg_database where datname = '$DB'),
         coalesce((select shobj_description(oid, 'pg_database') from pg_database where datname = '$DB'), '')" 2>"$ERR") \
  || { cat "$ERR" >&2; refuse "could not connect to the disposable server through $PGHOST"; }
IFS='|' read -r IS_SOCKET VER_OK SUPA_ROLES SOCKET_MATCH DB_EXISTS DB_MARK <<< "$INFO"
[ "$IS_SOCKET" = "t" ]    || refuse "the connection is not a Unix socket connection (server reports a TCP address)"
[ "$VER_OK" = "t" ]       || refuse "PostgreSQL 14 or newer is required"
[ "$SUPA_ROLES" = "0" ]   || refuse "this server has Supabase platform roles. It looks like a hosted Supabase database."
[ "$SOCKET_MATCH" = "t" ] || refuse "the connected server does not list $PGHOST in its unix_socket_directories"
if [ "$DB_EXISTS" != "0" ] && [ "$DB_MARK" != "$MARKER" ]; then
  refuse "a database named $DB already exists here and is not marked as a disposable harness database. Drop or rename it yourself first."
fi
echo "safety checks passed: unix socket $PGHOST port $PGPORT, local server, no hosted-platform roles, database $DB is disposable"

# Migration files must be exactly the pinned ones (the harness must test the real migrations).
if [ "$MIG" != "../../migrations" ]; then
  [ "${HARNESS_ALLOW_CUSTOM_MIG:-}" = "1" ] || refuse "MIG override needs HARNESS_ALLOW_CUSTOM_MIG=1 (custom migrations are not a verification of the repository)"
  echo "WARNING: custom migration directory $MIG. Checksum verification skipped. This run does NOT verify the repository migrations."
else
  ( cd "$MIG" && sha256sum -c --quiet "$OLDPWD/migrations.sha256" ) >"$ERR" 2>&1 \
    || { cat "$ERR" >&2; die 6 "migration files do not match migrations.sha256"; }
  echo "migration checksums verified (migrations.sha256)"
fi

# ------------------------------------------------------------------------------------------------
# 2. Helpers. Every SQL file runs with ON_ERROR_STOP=1 and its exit status is checked.
# ------------------------------------------------------------------------------------------------
# The older suite files start with "\set ON_ERROR_STOP 0". That line would switch the protection off, so it is replaced
# by a comment (same line number) in a temporary copy. The files themselves are not edited.
run_sql() {
  local f="$1" label="${2:-$1}" tmp rc
  [ -f "$f" ] || die 4 "missing SQL file: $f"
  tmp=$(mktemp)
  sed 's/^\\set ON_ERROR_STOP 0[[:space:]]*$/-- runner enforces ON_ERROR_STOP=1/' "$f" > "$tmp"
  "${PSQL[@]}" -v ON_ERROR_STOP=1 -q -d "$DB" -o /dev/null -f "$tmp" 2>"$ERR"
  rc=$?
  rm -f "$tmp"
  if [ "$rc" -ne 0 ] || grep -q 'ERROR:' "$ERR"; then
    echo "FAILED TO EXECUTE: $label (psql exit status $rc)" >&2
    sed -n '1,10p' "$ERR" >&2
    exit 4
  fi
}

q() { "${PSQL[@]}" -d "$DB" -At -F '|' -v ON_ERROR_STOP=1 -c "$1" 2>"$ERR" || { cat "$ERR" >&2; die 4 "query failed: $1"; }; }

build() {  # $1 = migration directory
  local mig="$1" f
  "${PSQL[@]}" -d postgres -v ON_ERROR_STOP=1 -q -c "drop database if exists $DB" -c "create database $DB" -c "comment on database $DB is '$MARKER'" >/dev/null 2>"$ERR" \
    || { cat "$ERR" >&2; die 3 "could not (re)create $DB"; }
  run_sql 00_stub.sql 00_stub.sql
  for f in original_defs/*.sql; do run_sql "$f" "$f"; done
  run_sql 01_seed.sql 01_seed.sql
  run_sql "$mig/20261218100000_age_policy_foundation.sql" "migration 20261218100000_age_policy_foundation.sql"
  run_sql "$mig/20261218100100_age_policy_enforcement.sql" "migration 20261218100100_age_policy_enforcement.sql"
  run_sql 10_helpers.sql 10_helpers.sql
}

FAILURES=0

# ------------------------------------------------------------------------------------------------
# 3. Build 1: regression suites
# ------------------------------------------------------------------------------------------------
echo
echo "== build 1: regression suites (A to K, $EXPECTED_REGRESSION checks) =="
build "$MIG"
i=0
for f in "${SUITES[@]}"; do
  run_sql "$f" "$f"
  got=$(q "select count(*) from public.t_results") || exit 4
  [ "$got" = "${CUMULATIVE[$i]}" ] || die 5 "after $f the suite has $got results, expected ${CUMULATIVE[$i]}. Some checks did not run."
  i=$((i + 1))
done
TOTAL=$(q "select count(*) from public.t_results") || exit 4
DISTINCT=$(q "select count(distinct name) from public.t_results") || exit 4
NULLS=$(q "select count(*) from public.t_results where ok is null") || exit 4
FAILS=$(q "select count(*) from public.t_results where not ok") || exit 4
[ "$TOTAL" = "$EXPECTED_REGRESSION" ] || die 5 "regression: $TOTAL checks ran, expected $EXPECTED_REGRESSION"
[ "$DISTINCT" = "$TOTAL" ] || die 5 "regression: duplicate check names ($DISTINCT distinct of $TOTAL)"
[ "$NULLS" = "0" ] || die 5 "regression: $NULLS checks have no result"
echo "regression checks: $TOTAL run, $FAILS failed"
q "select 'FAIL ' || name || ' :: ' || detail from public.t_results where not ok order by n"
FAILURES=$((FAILURES + FAILS))

# ------------------------------------------------------------------------------------------------
# 4. Build 2: scenario matrix on a fresh database
# ------------------------------------------------------------------------------------------------
echo
echo "== build 2: scenario matrix (fresh database, shipped configuration) =="
build "$MIG"
run_sql 70_scenarios.sql 70_scenarios.sql
STOT=$(q "select count(*) from public.t_scn") || exit 4
SDISTINCT=$(q "select count(distinct id) from public.t_scn") || exit 4
[ "$STOT" = "$EXPECTED_SCENARIOS" ] || die 5 "scenario matrix: $STOT scenarios ran, expected $EXPECTED_SCENARIOS"
[ "$SDISTINCT" = "$STOT" ] || die 5 "scenario matrix: duplicate scenario ids"
echo "ID | AREA | SCENARIO | EXPECTED | ACTUAL | RESULT"
q "select id, area, scenario, expected, actual, case when expected = actual then 'PASS' else 'FAIL' end from public.t_scn order by n"
SFAIL=$(q "select count(*) from public.t_scn where expected is distinct from actual") || exit 4
echo
echo "scenarios: $STOT run, $SFAIL failed"
FAILURES=$((FAILURES + SFAIL))

# ------------------------------------------------------------------------------------------------
# 5. Build 3: mutation proof. The main RLS gate is removed from a temporary COPY of the migration.
#    X01 to X04 must then fail by LEAKING one row each (expected 0, actual 1). The repository files are never edited.
# ------------------------------------------------------------------------------------------------
echo
echo "== build 3: mutation proof (the main RLS gate is REMOVED from a copy of the migration) =="
MUT=$(mktemp -d)
trap 'rm -f "$ERR"; rm -rf "$MUT"' EXIT
cp "$MIG/20261218100000_age_policy_foundation.sql" "$MUT/"
python3 - "$MIG/20261218100100_age_policy_enforcement.sql" "$MUT/20261218100100_age_policy_enforcement.sql" <<'PY' || die 7 "could not build the mutated migration copy"
import re, sys
s = open(sys.argv[1]).read()
pattern = r"create policy age_policy_gate on [^;]*;"
n = len(re.findall(pattern, s))
if n != 13:
    sys.exit("expected 13 gate policies in the migration, found %d" % n)
open(sys.argv[2], "w").write(re.sub(pattern, "", s))
print("removed %d gate policies from the temporary copy" % n)
PY
build "$MUT"
run_sql 70_scenarios.sql "70_scenarios.sql (mutation build)"
MTOT=$(q "select count(*) from public.t_scn") || exit 4
[ "$MTOT" = "$EXPECTED_SCENARIOS" ] || die 5 "mutation build: only $MTOT of $EXPECTED_SCENARIOS scenarios ran, so the result cannot be trusted"
q "select id || ' | expected ' || expected || ' | actual ' || actual || ' | ' || case when expected = actual then 'PASS' else 'FAIL (gate removal detected)' end from public.t_scn where id like 'X0%' order by n"
DETECTED=$(q "select count(*) from public.t_scn where id in ('X01','X02','X03','X04') and expected = '0' and actual = '1'") || exit 4
CONTROL=$(q "select count(*) from public.t_scn where id = 'X05' and expected = actual") || exit 4
echo "mutation check: gate removal was detected by $DETECTED of $EXPECTED_MUTATION gate scenarios (the control X05 passed: $CONTROL of 1)"
MISSED=$((EXPECTED_MUTATION - DETECTED))
[ "$CONTROL" = "1" ] || MISSED=$((MISSED + 1))
FAILURES=$((FAILURES + MISSED))

# ------------------------------------------------------------------------------------------------
# 6. Result
# ------------------------------------------------------------------------------------------------
GRAND=$((TOTAL + STOT + EXPECTED_MUTATION))
echo
echo "TOTAL: $GRAND checks (regression $TOTAL, scenarios $STOT, mutation proof $EXPECTED_MUTATION), $FAILURES failures"
[ "$FAILURES" = "0" ]
