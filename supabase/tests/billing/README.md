# Billing foundation tests

Runs only against a disposable PostgreSQL reached through a Unix socket (never TCP, never a hosted database).

    PGHOST=/path/to/dedicated/socket/dir PGPORT=54329 PGUSER=postgres ./run.sh

It reuses the stand-ins in ../age_policy (00_stub.sql, original_defs/, 01_seed.sql, 10_helpers.sql), adds invented accounts
(01_seed_users.sql), loads the three age-policy migrations and the billing migration (all pinned in migrations.sha256),
then runs:

1. 20_tests_a.sql: shipped defaults, free plan resolution, missing or invalid settings, off mode, shadow mode (42 checks)
2. 30_tests_b.sql: plan versions, enforce mode, reserve, settle, release, idempotency, expiry, ledger immutability (32 checks)
3. concurrency stage in run.sh plus 35_conc_check.sql: parallel sessions on one allowance (5 checks)
4. 40_tests_c.sql: Premium versus policy, internal versus customer cost, budgets, permissions, reconciliation, unconfigured allowances (62 checks)
5. seven mutation proofs: a copy of the migration is broken on purpose and the named checks must fail

Exit codes are the same as the age-policy harness. If any migration file changes, update migrations.sha256 on purpose.
