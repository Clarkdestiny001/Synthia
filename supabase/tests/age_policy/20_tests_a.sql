\set ON_ERROR_STOP 0
-- ============ A. backfill and migration safety ============
select public.t_chk('A1 backfill created rows only for valid DOBs (adult + minor)',
  (select count(*) from public.user_age) = 2 and exists (select 1 from public.user_age where user_id='11111111-1111-1111-1111-111111111111') and exists (select 1 from public.user_age where user_id='22222222-2222-2222-2222-222222222222'));
select public.t_chk('A2 backfilled records stay "declared", not verified, source backfill_metadata',
  (select bool_and(assurance_level='declared' and verified_at is null and source='backfill_metadata' and assurance_method='legacy_metadata' and legacy) from public.user_age));
select public.t_chk('A3 no row for account without DOB or with an impossible DOB',
  not exists (select 1 from public.user_age where user_id in ('33333333-3333-3333-3333-333333333333','44444444-4444-4444-4444-444444444444')));
select public.t_chk('A4 existing account metadata untouched by migration',
  (select raw_user_meta_data ->> 'date_of_birth' from auth.users where id='11111111-1111-1111-1111-111111111111') = '1995-05-05'
  and (select count(*) from auth.users) = 4);
select public.t_chk('A5 existing characters, sessions untouched',
  (select count(*) from public.characters) = 2 and (select count(*) from public.sessions) = 1);
select public.t_chk('A6 shipped defaults: mode off, teen disabled, DEFAULT unreviewed, NG adult_only pending',
  (select enforcement_mode='off' and not teen_tier_enabled from public.policy_settings)
  and (select status='unreviewed' and approval_state='none' from public.jurisdiction_policy where scope_type='default')
  and (select status='adult_only' and approval_state='pending' and legal_approval_ref is null and launch_min_age=18 from public.jurisdiction_policy where scope_code='NG'));
select public.t_chk('A7 only DEFAULT and NG rows exist (no invented approvals)',
  (select count(*) from public.jurisdiction_policy) = 2 and not exists (select 1 from public.jurisdiction_policy where approval_state='approved'));
select public.t_chk('A8 teen tier cannot be switched on without an approval reference',
  (select public.t_dml(null,'postgres','update public.policy_settings set teen_tier_enabled = true')) like 'ERR:%teen_tier_needs_approval%');
select public.t_chk('A9 approved policy row needs a legal reference',
  (select public.t_dml(null,'postgres',$q$update public.jurisdiction_policy set approval_state='approved' where scope_code='NG'$q$)) like 'ERR:%approved_needs_reference%');
select public.t_chk('A10 mode off: existing account behaviour unchanged (RLS helper returns true for anyone)',
  (select public.t_q('22222222-2222-2222-2222-222222222222','authenticated','select name from public.characters order by name')) = '[{"name":"AdultPublic"}]');
select public.t_chk('A11 mode off: anon still sees public characters exactly as before',
  (select public.t_q(null,'anon','select name from public.characters order by name')) = '[{"name":"AdultPublic"}]');

-- ============ B. age maths ============
select public.t_chk('B1 exactly 18 today vs one day before 18',
  public.age_on(date '2008-12-18', date '2026-12-18') = 18 and public.age_on(date '2008-12-18', date '2026-12-17') = 17);
select public.t_chk('B2 exactly 16 today vs one day before 16',
  public.age_on(date '2010-12-18', date '2026-12-18') = 16 and public.age_on(date '2010-12-18', date '2026-12-17') = 15);
select public.t_chk('B3 17 to 18 on the birthday itself',
  public.age_on(date '2008-12-19', date '2026-12-18') = 17 and public.age_on(date '2008-12-19', date '2026-12-19') = 18);
select public.t_chk('B4 Feb 29 birthday in a non leap year counts from 1 March',
  public.age_on(date '2008-02-29', date '2026-02-28') = 17 and public.age_on(date '2008-02-29', date '2026-03-01') = 18);
select public.t_chk('B5 Feb 29 birthday in a leap year counts on 29 Feb',
  public.age_on(date '2008-02-29', date '2028-02-28') = 19 and public.age_on(date '2008-02-29', date '2028-02-29') = 20);
select public.t_chk('B6 century year rule (2100 is not leap, 2000 is)',
  public.age_on(date '2000-02-29', date '2100-02-28') = 99 and public.age_on(date '2000-02-29', date '2100-03-01') = 100 and public.age_on(date '1996-02-29', date '2000-02-29') = 4);
select public.t_chk('B7 age comes from a calendar date, so an earlier zone date changes the answer at the boundary',
  public.age_on((public.policy_today('Pacific/Kiritimati') - interval '18 years')::date, public.policy_today('Pacific/Kiritimati')) = 18
  and public.age_on((public.policy_today('Pacific/Kiritimati') - interval '18 years')::date, public.policy_today('Etc/GMT+12')) = 17);
select public.t_chk('B8 policy_today follows the named zone and falls back to UTC for a bad zone',
  public.policy_today('Africa/Lagos') = (now() at time zone 'Africa/Lagos')::date and public.policy_today('Not/AZone') = (now() at time zone 'UTC')::date);
select public.t_chk('B9 invalid dates rejected by safe_date',
  public.safe_date('2020-02-31') is null and public.safe_date('1899-01-01') is null and public.safe_date('2999-01-01') is null and public.safe_date('abc') is null and public.safe_date('2020-02-29') = date '2020-02-29');
