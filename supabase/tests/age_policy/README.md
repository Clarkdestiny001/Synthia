# Age policy test harness

Purpose: prove the registration and enforcement flow works without creating real users or touching production.

## Two parts

1. `run.sh` runs entirely on a throwaway LOCAL Postgres (14 or newer). It refuses to run against anything except a dedicated local Unix socket directory (no TCP at all).
   It builds a database called `age_policy_test` from:
   - `00_stub.sql`: stand-ins for the Supabase pieces (auth.users, auth.uid, roles, the app tables and their existing policies)
   - `original_defs/`: the original function bodies as they were before the age policy
   - `01_seed.sql`: four invented legacy accounts (adult, 16 year old, no DOB, impossible DOB)
   - the two REAL migrations in `../../migrations/` (nothing is re-implemented, so the tests exercise the real triggers, resolver and RLS)
   Signups are real INSERTs into the stub `auth.users`, so the real trigger functions run. The whole database is dropped and rebuilt, so
   nothing depends on a rollback and nothing can escape to a real service (no network is used).
2. `live_readonly_checks.sql` is SELECT only and safe for the production SQL Editor. It checks configuration, RLS, grants, triggers,
   hash drift against the repository, and pure resolver cases. It never reads a DOB, email or content.

## Run it

    # one time: any local Postgres server, for example
    #   initdb -D /tmp/pgtest/data && pg_ctl -D /tmp/pgtest/data -o "-p 54329 -k /tmp/pgtest" start
    cd supabase/tests/age_policy
    PGHOST=/tmp/pgtest PGPORT=54329 PGUSER=postgres ./run.sh

Exit code 0 means every check passed. A failure prints the expected and the actual value.
To test an edited migration copy, set `MIG=/path/to/migrations`.

## Files

| File | What it does |
|---|---|
| run.sh | builds the disposable database three times (regression suites, scenario matrix, then a mutation build that removes the main RLS gate and must make X01 to X04 fail) and prints the report |
| 20 to 60 `*_tests_*.sql` | 155 regression checks (age maths, country decisions, registration trigger, OAuth gate, appeals, RLS, scheduler, fail closed, teen switches) |
| 70_scenarios.sql | 108 scenarios, each with an EXPECTED and an ACTUAL column |
| live_readonly_checks.sql | read only production verification |
| RESULTS.md | the last recorded run |

## Fixtures are invented

Country approvals in the test database use references like `TEST-FIXTURE-NG` and a made up country code `ZZ`. Vietnam is never approved.
These exist only in the disposable database. Production approvals must come from real legal review.

## Safety rules in run.sh

1. PGHOST must be an absolute Unix socket directory. Hostnames, localhost, 127.0.0.1 and ::1 are refused, because a TCP port can be an SSH tunnel to a hosted database. Shared directories (/tmp, /var/run/postgresql and similar) are refused, and the socket file must exist.
2. PGHOSTADDR, PGSERVICE, PGSERVICEFILE, PGSYSCONFDIR and any hosted looking PG*, DATABASE_URL or SUPABASE_DB_URL value are refused.
3. The server is verified with a read-only query before anything is dropped or created: Unix socket connection, version 14 or newer, no Supabase platform roles, socket directory matches. An existing age_policy_test database must carry the comment marker age_policy_harness_disposable.
4. Every psql call uses ON_ERROR_STOP=1. A SQL file that fails stops the run (exit 4).
5. Counts are asserted: regression 155, scenarios 108, mutation proof 4 (X01 to X04 must fail on gate removal, control X05 must pass). A wrong count exits 5.
6. The two migrations are pinned by migrations.sha256 (exit 6 on mismatch). Overriding MIG needs HARNESS_ALLOW_CUSTOM_MIG=1 and skips the checksum.

Exit codes: 0 pass, 1 check failed, 2 safety refusal, 3 build failed, 4 SQL file failed to execute, 5 wrong number of checks, 6 checksum mismatch, 7 missing tool.

## Self test

    PGHOST=/tmp/pgtest PGPORT=54329 PGUSER=postgres ./selftest.sh

Proves, on a temporary copy, that an injected SQL error stops the runner, that missing checks are detected, that TCP and unsafe targets are refused without dropping anything, and that a tampered migration is caught.

selftest.sh validates its own target (same rules as run.sh) before it makes any connection, and it refuses to create anything inside an existing age_policy_test database that does not carry the exact comment marker age_policy_harness_disposable.

## Fail-closed corrections (migration 20261219100000_age_policy_fail_closed.sql)

Suite 80_tests_f.sql (checks L01 to L36) covers: mode off, log, on; settings row missing, mode NULL, mode invalid, two rows (all deny); admin_set_enforcement_mode refusing to report success when no row was updated; proactive_mark_seen needing the proactive capability; admin_set_country_policy validation; and the scheduler (claim, context, deliver) for every configuration error, an ineligible user and a chat-only user. Build 4 of run.sh leaves the new migration out and requires the new checks to fail in exactly 23 named places, which proves they detect the old behaviour. The count is not added to the total.

## Global availability (migration 20261226230000_global_availability.sql)

This harness checks the four migrations up to 20261224120000 and still encodes the old rule that a country needs an approved policy row. It is kept as it was, so it still proves those migrations. The change to "every country is open unless explicitly blocked" is covered by its own harness in `../global_availability/` (run.sh: 46 checks on the full stack, the same checks failing on the old stack, and 6 checks for the one-time repair script in `supabase/maintenance/`).
