\set ON_ERROR_STOP 0
-- state: NG approved adult_only, ZZ open approved, mode off, terms version 1
create or replace function public.t_signup(p_email text, p_meta text, p_provider text default 'email') returns text language plpgsql as $$
begin
  insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values (p_email, p_meta::jsonb, jsonb_build_object('provider', p_provider));
  return 'OK';
exception when others then return 'ERR:' || sqlerrm;
end $$;
create or replace function public.t_meta(p_dob date, p_country text, p_tv text default '1', p_pv text default '1') returns text language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('date_of_birth', p_dob::text, 'country', p_country, 'terms_version', p_tv, 'privacy_version', p_pv))::text $$;

-- ============ D. email registration trigger ============
select public.t_chk('D1 mode off: email signup with no age data still works exactly as today', public.t_signup('off1@test','{}') = 'OK');
select public.t_chk('D2 mode off: nothing persisted for a signup without age data', not exists (select 1 from public.user_age a join auth.users u on u.id=a.user_id where u.email='off1@test'));
update public.policy_settings set enforcement_mode = 'log';
select public.t_chk('D3 mode log: ineligible signup is allowed but not persisted', public.t_signup('log1@test', public.t_meta(public.t_dobyo(15),'NG')) = 'OK'
  and not exists (select 1 from public.user_age a join auth.users u on u.id=a.user_id where u.email='log1@test'));
update public.policy_settings set enforcement_mode = 'on';
select public.t_chk('D4 mode on: no age data rejected (also blocks magic-link signups of unknown emails)', public.t_signup('on1@test','{}') like 'ERR:%age_policy_incomplete%');
select public.t_chk('D5 mode on: under 16 rejected', public.t_signup('on2@test', public.t_meta(public.t_dobyo(15),'NG')) like 'ERR:%age_policy_rejected%');
select public.t_chk('D6 mode on: exactly one day short of 16 rejected', public.t_signup('on3@test', public.t_meta(public.t_dobyo(16,1),'NG')) like 'ERR:%age_policy_rejected%');
select public.t_chk('D7 mode on: 16 and 17 rejected while teen tier is off', public.t_signup('on4@test', public.t_meta(public.t_dobyo(16),'NG')) like 'ERR:%age_policy_rejected%' and public.t_signup('on5@test', public.t_meta(public.t_dobyo(17),'NG')) like 'ERR:%age_policy_rejected%');
select public.t_chk('D8 mode on: missing country rejected', public.t_signup('on6@test', public.t_meta(public.t_dobyo(30), null)) like 'ERR:%age_policy_incomplete%');
select public.t_chk('D9 mode on: missing DOB rejected', public.t_signup('on7@test', public.t_meta(null,'NG')) like 'ERR:%age_policy_incomplete%');
select public.t_chk('D10 mode on: terms or privacy not accepted (wrong or missing version) rejected', public.t_signup('on8@test', public.t_meta(public.t_dobyo(30),'NG','0','1')) like 'ERR:%age_policy_incomplete%' and public.t_signup('on9@test', public.t_meta(public.t_dobyo(30),'NG','1','')) like 'ERR:%age_policy_incomplete%');
select public.t_chk('D11 mode on: unreviewed country rejected', public.t_signup('on10@test', public.t_meta(public.t_dobyo(30),'US')) like 'ERR:%age_policy_rejected%');
select public.t_chk('D12 mode on: impossible DOB string rejected', public.t_signup('on11@test','{"date_of_birth":"2020-02-31","country":"NG","terms_version":"1","privacy_version":"1"}') like 'ERR:%age_policy_incomplete%');
select public.t_chk('D13 rejected registrations create no account at all', (select count(*) from auth.users where email like 'on%@test') = 0);
select public.t_chk('D14 eligible NG adult registers', public.t_signup('ok1@test', public.t_meta(public.t_dobyo(30),'NG')) = 'OK');
select public.t_chk('D15 eligible registration stored protected records (age, country, terms, privacy, audit)',
  exists (select 1 from public.user_age a join auth.users u on u.id=a.user_id where u.email='ok1@test' and a.assurance_level='declared' and a.source='registration' and a.verified_at is null)
  and exists (select 1 from public.user_jurisdiction j join auth.users u on u.id=j.user_id where u.email='ok1@test' and j.declared_country='NG')
  and (select count(*) from public.legal_acceptances l join auth.users u on u.id=l.user_id where u.email='ok1@test') = 2
  and exists (select 1 from public.age_audit x join auth.users u on u.id=x.user_id where u.email='ok1@test' and x.event='dob_submitted'));
select public.t_chk('D16 stored DOB is a date (not a timestamp)', (select data_type from information_schema.columns where table_name='user_age' and column_name='date_of_birth') = 'date');
select public.t_chk('D17 signup in an open country works (ZZ adult)', public.t_signup('ok2@test', public.t_meta(public.t_dobyo(25,0,'UTC'),'ZZ')) = 'OK');
select public.t_chk('D18 OAuth account is created pending, with no age records', public.t_signup('g1@test','{}','google') = 'OK' and public.t_signup('a1@test','{}','apple') = 'OK'
  and not exists (select 1 from public.user_age a join auth.users u on u.id=a.user_id where u.email in ('g1@test','a1@test')));
select public.t_chk('D19 pending OAuth account resolves to needs_dob and is not allowed',
  (public.policy_core((select id from auth.users where email='g1@test'), null, null) ->> 'decision') = 'needs_dob' and (public.policy_core((select id from auth.users where email='g1@test'), null, null) ->> 'allowed') = 'false');

-- ============ E. age gate (Apple, Google, existing accounts) ============
-- Each step runs in its own statement, so checks can see what the previous call changed.
create table public.t_last (k text primary key, v jsonb);
create or replace function public.t_gate(p_email text, p_dob date, p_country text, p_det text default null, p_tv text default '1', p_pv text default '1') returns jsonb language plpgsql as $$
declare r jsonb;
begin
  r := public.submit_age_gate_server(public.t_sec(), (select id from auth.users where email = p_email), p_dob, p_country, p_tv, p_pv, p_det);
  insert into public.t_last values ('last', r) on conflict (k) do update set v = excluded.v;
  return r;
end $$;
create or replace function public.t_last_decision() returns text language sql as $$ select v ->> 'decision' from public.t_last where k='last' $$;
create or replace function public.t_last_deleted() returns text language sql as $$ select v ->> 'deleted' from public.t_last where k='last' $$;

select public.t_chk('E1 wrong server secret refused', (select public.t_q(null,'anon',$q$select public.submit_age_gate_server('wrong-wrong-wrong-wrong-wrong-0', '11111111-1111-1111-1111-111111111111', null, 'NG','1','1', null)$q$)) like 'ERR:%forbidden%');

select public.t_gate('g1@test', public.t_dobyo(30), 'NG');
select public.t_chk('E2 Google user submits eligible DOB + country: allowed, records created',
  public.t_last_decision() = 'allow' and exists (select 1 from public.user_age a join auth.users u on u.id=a.user_id where u.email='g1@test')
  and (select count(*) from public.legal_acceptances l join auth.users u on u.id=l.user_id where u.email='g1@test') = 2);
select public.t_gate('g1@test', date '1980-01-01', 'NG');
select public.t_chk('E3 saved DOB is locked: a second submission with another DOB is ignored',
  public.t_last_decision() = 'allow' and (select a.date_of_birth from public.user_age a join auth.users u on u.id=a.user_id where u.email='g1@test') = public.t_dobyo(30));
select public.t_gate('g1@test', null, 'ZZ');
select public.t_chk('E4 saved country cannot be changed through the gate (residence process only)',
  public.t_last_decision() = 'allow' and (select j.declared_country from public.user_jurisdiction j join auth.users u on u.id=j.user_id where u.email='g1@test') = 'NG');

select public.t_gate('a1@test', public.t_dobyo(14), 'NG');
select public.t_chk('E5 Apple user under 16: rejected and the pending account is DELETED',
  public.t_last_deleted() = 'true' and public.t_last_decision() = 'blocked_age' and not exists (select 1 from auth.users where email='a1@test'));
select public.t_chk('E6 minimal security record only: no user id, no DOB, hashed subject', exists (select 1 from public.age_audit where event='rejected_underage_account_deleted' and user_id is null and subject_ref is not null and dob_before is null and dob_after is null and details = '{}'::jsonb));
select public.t_chk('E6b nothing left behind for the deleted account (age, country, terms rows)',
  (select count(*) from public.user_age) = (select count(*) from auth.users u join public.user_age a on a.user_id = u.id)
  and (select count(*) from public.user_jurisdiction) = (select count(*) from auth.users u join public.user_jurisdiction a on a.user_id = u.id));
select public.t_signup('a2@test','{}','apple');
select public.t_gate('a2@test', public.t_dobyo(17), 'NG');
select public.t_chk('E7 Apple user aged 17 in an adult only country: rejected and deleted (teen tier off)',
  public.t_last_decision() = 'blocked_age' and public.t_last_deleted() = 'true' and not exists (select 1 from auth.users where email='a2@test'));
select public.t_signup('g2@test','{}','google');
select public.t_gate('g2@test', public.t_dobyo(30), 'US');
select public.t_chk('E8 Google user in an unreviewed country: clear refusal, nothing stored, account kept pending (not deleted)',
  public.t_last_decision() = 'blocked_region' and public.t_last_deleted() = 'false' and exists (select 1 from auth.users where email='g2@test')
  and not exists (select 1 from public.user_age a join auth.users u on u.id=a.user_id where u.email='g2@test') and not exists (select 1 from public.user_jurisdiction j join auth.users u on u.id=j.user_id where u.email='g2@test'));
select public.t_gate('g2@test', public.t_dobyo(30), 'NG', null, '0', '1');
select public.t_chk('E9 gate with a stale terms version is refused', public.t_last_decision() = 'needs_terms');
select public.t_gate('g2@test', null, 'NG');
select public.t_chk('E10a missing DOB asked for', public.t_last_decision() = 'needs_dob');
select public.t_gate('g2@test', public.t_dobyo(30), null);
select public.t_chk('E10b missing country asked for', public.t_last_decision() = 'needs_country');
select public.t_gate('g2@test', public.t_dobyo(30), 'NG', 'US');
select public.t_chk('E11 detected country differing from the declared one blocks the gate while it is resolved', public.t_last_decision() = 'needs_country_review' and not exists (select 1 from public.user_age a join auth.users u on u.id=a.user_id where u.email='g2@test'));
select public.t_chk('E12a existing account WITHOUT DOB is told to complete the age gate', (public.policy_core('33333333-3333-3333-3333-333333333333', null, null) ->> 'decision') = 'needs_dob');
select public.t_gate('nodob@test', public.t_dobyo(40), 'NG');
select public.t_chk('E12b ...and after the gate it has protected records (source age_gate)', public.t_last_decision() = 'allow' and (select source from public.user_age where user_id='33333333-3333-3333-3333-333333333333') = 'age_gate');
select public.t_chk('E13 existing account with DOB but no country (u1) is asked for the country only, not DOB or terms',
  (public.policy_core('11111111-1111-1111-1111-111111111111', null, null) ->> 'decision') = 'needs_country'
  and (public.policy_core('11111111-1111-1111-1111-111111111111', null, null) -> 'missing') = '["country"]'::jsonb);
select public.t_gate('adult@test', null, 'NG');
select public.t_chk('E14 u1 supplies country: allowed, original backfilled DOB and assurance untouched',
  public.t_last_decision() = 'allow' and (select source from public.user_age where user_id='11111111-1111-1111-1111-111111111111') = 'backfill_metadata'
  and (select date_of_birth from public.user_age where user_id='11111111-1111-1111-1111-111111111111') = date '1995-05-05');
select public.t_gate('minor@test', null, 'NG');
select public.t_chk('E15 existing minor (u2, 16 in NG) is evaluated under the new policy and refused, NOT deleted',
  public.t_last_decision() = 'blocked_age' and exists (select 1 from auth.users where id='22222222-2222-2222-2222-222222222222') and exists (select 1 from public.user_age where user_id='22222222-2222-2222-2222-222222222222'));
select public.t_signup('g3@test','{}','google');
insert into public.sessions (user_id, character_id) select id, null from auth.users where email='g3@test';
select public.t_gate('g3@test', public.t_dobyo(12), 'NG');
select public.t_chk('E16 pending OAuth account that has data of its own is never deleted by the gate',
  public.t_last_decision() = 'blocked_age' and public.t_last_deleted() = 'false' and exists (select 1 from auth.users where email='g3@test'));
select public.t_signup('g4@test','{}','google');
select public.t_signup('g5@test','{}','google');
update auth.users set created_at = now() - interval '10 days' where email in ('g4@test','g2@test','g3@test','ok1@test');
select public.t_dml(null,'postgres',$q$select 1$q$);
insert into public.t_last values ('purged', to_jsonb(public.purge_stale_pending_accounts(public.t_sec())));
select public.t_chk('E17 purge removed only stale pending OAuth accounts with no data (g4, g2)',
  (select v from public.t_last where k='purged') = '2'::jsonb and not exists (select 1 from auth.users where email in ('g4@test','g2@test'))
  and exists (select 1 from auth.users where email in ('g3@test','g5@test','ok1@test')));
select public.t_chk('E18 decision log has no date of birth column', not exists (select 1 from information_schema.columns where table_name='policy_decision_log' and (column_name ilike '%birth%' or column_name ilike '%dob%')));
select public.t_chk('E19 audit never holds a DOB except in approved corrections', not exists (select 1 from public.age_audit where (dob_before is not null or dob_after is not null) and event <> 'dob_correction_approved'));
select public.t_chk('E20 purge left an audit record without a user id', exists (select 1 from public.age_audit where event='pending_account_purged' and user_id is null));
