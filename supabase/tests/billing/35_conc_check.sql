-- Concurrency checks. The runner has just fired parallel sessions and passes the counts in as psql variables.
\set ON_ERROR_STOP 0
select public.t_chk('G01 20 parallel reservations against an allowance of 5: exactly 5 succeed, 15 are refused',
  :dave_new = 5 and :dave_no = 15 and (select reserved = 5 and consumed = 0 and granted = 5 from public.t_per('dave@test', 'chat'))
  and (select count(*) from public.usage_operations where user_id = public.t_uid('dave@test')) = 5);
select public.t_chk('G02 12 parallel requests of 30 against 100: exactly 3 fit, 9 are refused, never over the allowance',
  :erin_new = 3 and :erin_no = 9 and (select reserved = 90 and granted = 100 from public.t_per('erin@test', 'voice')));
select public.t_chk('G03 20 parallel calls with the same idempotency key create one operation and hold once',
  :frank_new = 1 and :frank_replay = 19 and (select count(*) from public.usage_operations where user_id = public.t_uid('frank@test') and idempotency_key = 'conc-frank-same-key') = 1
  and (select reserved = 1 from public.t_per('frank@test', 'chat')) and (select count(*) from public.usage_ledger where user_id = public.t_uid('frank@test') and kind = 'reserve') = 1);
select public.t_chk('G04 10 parallel settles of one operation charge exactly once',
  :heidi_new = 1 and :heidi_replay = 9 and (select reserved = 0 and consumed = 1 from public.t_per('heidi@test', 'chat'))
  and (select count(*) from public.usage_ledger where user_id = public.t_uid('heidi@test') and kind = 'settle') = 1);
select public.t_chk('G05 settle and release racing on one operation: exactly one outcome wins and the counters agree with it',
  (:race_settle_new + :race_release_new) = 1
  and (select reserved = 0 from public.t_per('grace@test', 'chat'))
  and ((:race_settle_new = 1 and (select consumed = 1 from public.t_per('grace@test', 'chat')) and (select state from public.usage_operations where idempotency_key = 'conc-grace-race') = 'settled'
        and (select count(*) from public.usage_ledger where operation_id = (select id from public.usage_operations where idempotency_key = 'conc-grace-race') and kind in ('settle', 'release')) = 1)
    or (:race_release_new = 1 and (select consumed = 0 from public.t_per('grace@test', 'chat')) and (select state from public.usage_operations where idempotency_key = 'conc-grace-race') = 'released'
        and (select count(*) from public.usage_ledger where operation_id = (select id from public.usage_operations where idempotency_key = 'conc-grace-race') and kind in ('settle', 'release')) = 1)));
