\set ON_ERROR_STOP 0
-- =====================================================================================================
-- Scenario matrix. Every row records EXPECTED and ACTUAL text, so a failure shows both.
-- Runs on a freshly built disposable database (see run.sh). All people, emails and approval references
-- below are invented test fixtures. Nothing here touches a real project.
-- =====================================================================================================
create table if not exists public.t_last (k text primary key, v jsonb);
create table public.t_scn (n serial primary key, id text, area text, scenario text, expected text, actual text);
create or replace function public.t_s(p_id text, p_area text, p_scenario text, p_expected text, p_actual text) returns void language sql as $$
  insert into public.t_scn (id, area, scenario, expected, actual) values (p_id, p_area, p_scenario, p_expected, coalesce(p_actual, '<null>')) $$;

create or replace function public.t_signup(p_email text, p_meta text, p_provider text default 'email') returns text language plpgsql as $$
begin
  insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values (p_email, p_meta::jsonb, jsonb_build_object('provider', p_provider));
  return 'created';
exception when others then return 'rejected:' || sqlerrm;
end $$;
create or replace function public.t_meta(p_dob text, p_country text, p_tv text default '1', p_pv text default '1') returns text language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('date_of_birth', p_dob, 'country', p_country, 'terms_version', p_tv, 'privacy_version', p_pv))::text $$;
create or replace function public.t_dobyo(p_years int, p_extra_days int default 0, p_tz text default 'Africa/Lagos') returns date language sql as $$
  select ((public.policy_today(p_tz) - make_interval(years => p_years))::date + p_extra_days) $$;
create or replace function public.t_id(p_email text) returns uuid language sql as $$ select id from auth.users where email = p_email $$;
create or replace function public.t_cnt(p_uid text, p_role text, p_sql text) returns text language plpgsql as $$
declare r text;
begin r := public.t_q(p_uid, p_role, p_sql); if r like 'ERR:%' then return r; end if; return jsonb_array_length(r::jsonb)::text; end $$;
create or replace function public.t_dec(p_user uuid, p_det text default null) returns jsonb language sql as $$
  select public.policy_check_server(public.t_sec(), p_user, p_det, 'api') $$;
create or replace function public.t_gate(p_email text, p_dob date, p_country text, p_det text default null) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  r := public.submit_age_gate_server(public.t_sec(), public.t_id(p_email), p_dob, p_country, '1', '1', p_det);
  insert into public.t_last values ('last', r) on conflict (k) do update set v = excluded.v;
  return r;
end $$;

-- ---------- 0. shipped configuration (what production has today) ----------
select public.t_s('S00a', 'config', 'shipped mode', 'off', (select enforcement_mode from public.policy_settings where id));
select public.t_s('S00b', 'config', 'shipped teen tier', 'false', (select teen_tier_enabled::text from public.policy_settings where id));
select public.t_s('S00c', 'config', 'shipped country rows (current versions)', 'DEFAULT:unreviewed:none,NG:adult_only:pending',
  (select string_agg(scope_code || ':' || status || ':' || approval_state, ',' order by scope_code) from public.jurisdiction_policy where superseded_at is null));
select public.t_s('S00d', 'config', 'Vietnam has no policy row (so it is unreviewed)', '0', (select count(*)::text from public.jurisdiction_policy where scope_code = 'VN'));

-- ---------- fixtures: approvals are invented and exist only in this disposable database ----------
select public.t_q('11111111-1111-1111-1111-111111111111', 'authenticated', $q$select public.admin_set_country_policy('country','NG','adult_only','approved','TEST-FIXTURE-NG',18,'Africa/Lagos',null,'test fixture')$q$) as ng \gset
select public.t_q('11111111-1111-1111-1111-111111111111', 'authenticated', $q$select public.admin_set_country_policy('country','ZZ','open','approved','TEST-FIXTURE-ZZ',16,'UTC',null,'test fixture')$q$) as zz \gset
select public.t_s('S00e', 'config', 'fixture approvals recorded by an admin (not VN)', 'NG,ZZ',
  (select string_agg(scope_code, ',' order by scope_code) from public.jurisdiction_policy where superseded_at is null and approval_state = 'approved'));
update public.policy_settings set enforcement_mode = 'on';

-- ---------- 1. email registration, enforcement ON ----------
select public.t_s('R01', 'email signup', 'valid adult (30), Nigeria, terms 1, privacy 1', 'created', public.t_signup('r01@test', public.t_meta(public.t_dobyo(30)::text, 'NG')));
select public.t_s('R02', 'email signup', 'under minimum age (15), Nigeria', 'rejected:age_policy_rejected', public.t_signup('r02@test', public.t_meta(public.t_dobyo(15)::text, 'NG')));
select public.t_s('R03', 'email signup', 'exactly 16, adult-only country', 'rejected:age_policy_rejected', public.t_signup('r03@test', public.t_meta(public.t_dobyo(16)::text, 'NG')));
select public.t_s('R04', 'email signup', '17, adult-only country', 'rejected:age_policy_rejected', public.t_signup('r04@test', public.t_meta(public.t_dobyo(17)::text, 'NG')));
select public.t_s('R05', 'email signup', 'exactly 18 today, Nigeria', 'created', public.t_signup('r05@test', public.t_meta(public.t_dobyo(18)::text, 'NG')));
select public.t_s('R06', 'email signup', 'turns 18 tomorrow, Nigeria', 'rejected:age_policy_rejected', public.t_signup('r06@test', public.t_meta(public.t_dobyo(18, 1)::text, 'NG')));
select public.t_s('R07', 'email signup', 'missing date of birth', 'rejected:age_policy_incomplete', public.t_signup('r07@test', public.t_meta(null, 'NG')));
select public.t_s('R08', 'email signup', 'missing country', 'rejected:age_policy_incomplete', public.t_signup('r08@test', public.t_meta(public.t_dobyo(30)::text, null)));
select public.t_s('R09', 'email signup', 'future date of birth', 'rejected:age_policy_rejected', public.t_signup('r09@test', public.t_meta((current_date + 400)::text, 'NG')));
select public.t_s('R10', 'email signup', 'Vietnam (VN, unreviewed), adult 30', 'rejected:age_policy_rejected', public.t_signup('r10@test', public.t_meta(public.t_dobyo(30)::text, 'VN')));
select public.t_s('R11', 'email signup', 'another unreviewed country (US), adult 30', 'rejected:age_policy_rejected', public.t_signup('r11@test', public.t_meta(public.t_dobyo(30)::text, 'US')));
select public.t_s('R12', 'email signup', 'wrong terms version (0)', 'rejected:age_policy_incomplete', public.t_signup('r12@test', public.t_meta(public.t_dobyo(30)::text, 'NG', '0', '1')));
select public.t_s('R13', 'email signup', 'wrong privacy version (2)', 'rejected:age_policy_incomplete', public.t_signup('r13@test', public.t_meta(public.t_dobyo(30)::text, 'NG', '1', '2')));
select public.t_s('R14', 'email signup', 'terms version missing', 'rejected:age_policy_incomplete', public.t_signup('r14@test', public.t_meta(public.t_dobyo(30)::text, 'NG', null, '1')));
select public.t_s('R15', 'email signup', 'malformed country (NGA)', 'rejected:age_policy_incomplete', public.t_signup('r15@test', public.t_meta(public.t_dobyo(30)::text, 'NGA')));
select public.t_s('R16', 'email signup', 'impossible date (2001-02-30)', 'rejected:age_policy_incomplete', public.t_signup('r16@test', public.t_meta('2001-02-30', 'NG')));
select public.t_signup('r17@test', public.t_meta(public.t_dobyo(30)::text, 'ng')) as r17 \gset
select public.t_s('R17', 'email signup', 'lowercase country ng is accepted and stored as NG', 'created:NG', :'r17' || ':' || coalesce((select declared_country from public.user_jurisdiction where user_id = public.t_id('r17@test')), '<none>'));
select public.t_s('R18', 'email signup', 'open country (ZZ), adult', 'created', public.t_signup('r18@test', public.t_meta(public.t_dobyo(30,0,'UTC')::text, 'ZZ')));
select public.t_s('R19', 'email signup', 'every rejected registration leaves NO account', '0',
  (select count(*)::text from auth.users where email in ('r02@test','r03@test','r04@test','r06@test','r07@test','r08@test','r09@test','r10@test','r11@test','r12@test','r13@test','r14@test','r15@test','r16@test')));
select public.t_s('R20', 'email signup', 'every rejected registration leaves NO age, country or terms record',
  '0', (select (select count(*) from public.user_age a where a.user_id not in (select id from auth.users)) + (select count(*) from public.user_jurisdiction j where j.user_id not in (select id from auth.users)) + (select count(*) from public.legal_acceptances l where l.user_id not in (select id from auth.users)))::text);

-- ---------- 2. persistence of an allowed registration (r01) ----------
select public.t_s('P01', 'persistence', 'stored date of birth equals the submitted date', 'true', (select (a.date_of_birth = public.t_dobyo(30))::text from public.user_age a where a.user_id = public.t_id('r01@test')));
select public.t_s('P02', 'persistence', 'DOB column type is date', 'date', (select data_type from information_schema.columns where table_schema = 'public' and table_name = 'user_age' and column_name = 'date_of_birth'));
select public.t_s('P03', 'persistence', 'assurance and source', 'declared/registration', (select a.assurance_level || '/' || a.source from public.user_age a where a.user_id = public.t_id('r01@test')));
select public.t_s('P04', 'persistence', 'country stored', 'NG', (select declared_country from public.user_jurisdiction where user_id = public.t_id('r01@test')));
select public.t_s('P05', 'persistence', 'terms and privacy acceptances with version 1', 'privacy:1,terms:1',
  (select string_agg(document || ':' || version, ',' order by document) from public.legal_acceptances where user_id = public.t_id('r01@test')));
select public.t_s('P06', 'persistence', 'exactly one registration audit record for this user: dob_submitted, actor user, reason registration, subject_ref is the sha256 of the user id', '1',
  (select count(*)::text from public.age_audit w where w.user_id = (public.t_id('r01@test'))::text::uuid and w.event = 'dob_submitted' and w.actor = 'user' and w.reason = 'registration'
     and w.subject_ref = encode(extensions.digest((public.t_id('r01@test'))::text, 'sha256'), 'hex')));
select public.t_s('P07', 'persistence', 'residence history starts with the country', '1', (select count(*)::text from public.residence_history where user_id = public.t_id('r01@test')));
select public.t_s('P08', 'persistence', 'registered adult resolves to allow, adult tier', 'allow/adult', public.t_dec(public.t_id('r01@test')) ->> 'decision' || '/' || (public.t_dec(public.t_id('r01@test')) ->> 'tier'));
select public.t_s('P09', 'persistence', 'resolver output never contains a date of birth', 'false', (public.t_dec(public.t_id('r01@test'))::text ~ '\d{4}-\d{2}-\d{2}')::text);

-- ---------- 3. leap year ----------
select public.t_s('L01', 'leap year', 'born 29 Feb 2008: age on 28 Feb 2026', '17', public.age_on('2008-02-29', '2026-02-28')::text);
select public.t_s('L02', 'leap year', 'born 29 Feb 2008: age on 1 Mar 2026 (non-leap year, birthday counts from 1 March)', '18', public.age_on('2008-02-29', '2026-03-01')::text);
select public.t_s('L03', 'leap year', 'born 29 Feb 2008: age on 29 Feb 2028 (leap year)', '20', public.age_on('2008-02-29', '2028-02-29')::text);
select public.t_s('L04', 'leap year', 'born 29 Feb 2008, Nigeria, day before the birthday counts: blocked (17)', 'blocked_age', public.policy_eval('2008-02-29', 'NG', null, 'declared', '2026-02-28') ->> 'decision');
select public.t_s('L05', 'leap year', 'born 29 Feb 2008, Nigeria, 1 Mar 2026: allowed (18)', 'allow', public.policy_eval('2008-02-29', 'NG', null, 'declared', '2026-03-01') ->> 'decision');
select public.t_s('L06', 'leap year', 'born 29 Feb 2000 (leap century) accepted as a real date', '2000-02-29', public.safe_date('2000-02-29')::text);
select public.t_s('L07', 'leap year', 'born 29 Feb 2100 is not a real date', '<null>', coalesce(public.safe_date('2100-02-29')::text, '<null>'));
select public.t_s('L08', 'leap year', 'born 29 Feb 2010 (not a leap year) is not a real date', '<null>', coalesce(public.safe_date('2010-02-29')::text, '<null>'));

-- ---------- 4. country handling (policy resolver with a stored user) ----------
select public.t_s('C01', 'country', 'declared NG, detected NG', 'allow', public.t_dec(public.t_id('r01@test'), 'NG') ->> 'decision');
select public.t_s('C02', 'country', 'declared NG, detected VN (unreviewed): stricter rule applies', 'needs_country_review', public.t_dec(public.t_id('r01@test'), 'VN') ->> 'decision');
select public.t_s('C03', 'country', 'declared NG, detected ZZ (open): never loosened, adult still allowed', 'allow', public.t_dec(public.t_id('r01@test'), 'ZZ') ->> 'decision');
select public.t_s('C04', 'country', 'travel to VN did not change the registered residence', 'NG', (select declared_country from public.user_jurisdiction where user_id = public.t_id('r01@test')));
select public.t_s('C05', 'country', 'back home: allowed again with no manual step', 'allow', public.t_dec(public.t_id('r01@test'), 'NG') ->> 'decision');
select public.t_s('C06', 'country', 'resolver: 17 declared ZZ (open) detected NG (adult only): refused, IP cannot unlock', 'blocked_age', public.policy_eval(public.t_dobyo(17), 'ZZ', 'NG', 'declared', null) ->> 'decision');
select public.t_s('C07', 'country', 'resolver: 30 declared VN: blocked_region', 'blocked_region', public.policy_eval(public.t_dobyo(30), 'VN', null, 'declared', null) ->> 'decision');
select public.t_s('C08', 'country', 'resolver: missing country', 'needs_country', public.policy_eval(public.t_dobyo(30), null, null, 'declared', null) ->> 'decision');
select public.t_s('C09', 'country', 'resolver: missing DOB', 'needs_dob', public.policy_eval(null, 'NG', null, 'declared', null) ->> 'decision');
select public.t_s('C10', 'country', 'a non-admin cannot approve Vietnam', 'forbidden',
  regexp_replace(public.t_q('22222222-2222-2222-2222-222222222222', 'authenticated', $q$select public.admin_set_country_policy('country','VN','open','approved','X',18,'UTC',null,'n')$q$), '^ERR:', ''));
select public.t_s('C11', 'country', 'Vietnam is still not approved after the above', '0', (select count(*)::text from public.jurisdiction_policy where scope_code = 'VN'));

-- ---------- 5. OAuth pending state ----------
select public.t_s('O01', 'oauth', 'Google signup is created (pending)', 'created', public.t_signup('o01@test', '{}', 'google'));
select public.t_s('O02', 'oauth', 'pending account has no age or country records', '0', ((select count(*) from public.user_age where user_id = public.t_id('o01@test')) + (select count(*) from public.user_jurisdiction where user_id = public.t_id('o01@test')))::text);
select public.t_s('O03', 'oauth', 'pending account resolves to needs_dob, not allowed', 'needs_dob/false', public.t_dec(public.t_id('o01@test')) ->> 'decision' || '/' || (public.t_dec(public.t_id('o01@test')) ->> 'allowed'));
select public.t_s('O04', 'oauth', 'pending account has every capability off', '0', (select count(*)::text from jsonb_each_text(public.t_dec(public.t_id('o01@test')) -> 'capabilities') c where c.value = 'true'));
select public.t_s('O05', 'oauth', 'pending account cannot create a character (RLS)', 'blocked', case when public.t_dml(public.t_id('o01@test')::text, 'authenticated', $q$insert into public.characters (owner_id, name, visibility) values (auth.uid(), 'x', 'private')$q$) like 'ERR:%' then 'blocked' else 'allowed' end);
select public.t_s('O06', 'oauth', 'pending account sees no public characters', '0', public.t_cnt(public.t_id('o01@test')::text, 'authenticated', 'select id from public.characters'));
select public.t_s('O07', 'oauth', 'pending account is refused by the user-facing function', 'blocked', case when public.t_q(public.t_id('o01@test')::text, 'authenticated', $q$select public.submit_report('52222222-0000-0000-0000-000000000001'::uuid, 'x', 'y', null)$q$) like '%age_policy_blocked%' then 'blocked' else 'not-blocked' end);
select public.t_s('O08', 'oauth', 'Google user completes the gate: adult NG', 'allow', public.t_gate('o01@test', public.t_dobyo(25), 'NG') ->> 'decision');
select public.t_s('O09', 'oauth', 'after the gate the age and country records exist', '1/1', (select count(*) from public.user_age where user_id = public.t_id('o01@test'))::text || '/' || (select count(*) from public.user_jurisdiction where user_id = public.t_id('o01@test'))::text);
select public.t_s('O10', 'oauth', 'Apple signup', 'created', public.t_signup('o02@test', '{}', 'apple'));
select public.t_gate('o02@test', public.t_dobyo(15), 'NG') as o11 \gset
select public.t_s('O11', 'oauth', 'Apple user aged 15: refused and the pending account deleted', 'blocked_age/0',
  (select v ->> 'decision' from public.t_last where k = 'last') || '/' || (select count(*)::text from auth.users where email = 'o02@test'));
select public.t_s('O12', 'oauth', 'Google signup 3', 'created', public.t_signup('o03@test', '{}', 'google'));
select public.t_s('O13', 'oauth', 'Google user in Vietnam: refused, nothing stored, account kept pending', 'blocked_region/1/0',
  (public.t_gate('o03@test', public.t_dobyo(30), 'VN') ->> 'decision') || '/' || (select count(*)::text from auth.users where email = 'o03@test') || '/' || (select count(*)::text from public.user_age where user_id = public.t_id('o03@test')));
select public.t_s('O14', 'oauth', 'that pending account is still gated', 'needs_dob', public.t_dec(public.t_id('o03@test')) ->> 'decision');

-- ---------- 6. legacy accounts (seeded before the migration) ----------
select public.t_s('G01', 'legacy', 'adult with valid DOB but no country yet: asked for the country only', 'needs_country', public.t_dec('11111111-1111-1111-1111-111111111111', 'NG') ->> 'decision');
select public.t_s('G02', 'legacy', 'backfilled record is marked legacy, declared, unverified', 'true/declared/backfill_metadata', (select a.legacy::text || '/' || a.assurance_level || '/' || a.source from public.user_age a where user_id = '11111111-1111-1111-1111-111111111111'));
select public.t_s('G03', 'legacy', 'account with no DOB must pass the age gate', 'needs_dob', public.t_dec('33333333-3333-3333-3333-333333333333') ->> 'decision');
select public.t_s('G04', 'legacy', 'account with an impossible DOB must pass the age gate', 'needs_dob', public.t_dec('44444444-4444-4444-4444-444444444444') ->> 'decision');
select public.t_gate('adult@test', null, 'NG') as g1 \gset
select public.t_s('G05', 'legacy', 'legacy adult supplies the country: allowed, not asked for terms again', 'allow', (select v ->> 'decision' from public.t_last where k = 'last'));
select public.t_s('G05b', 'legacy', 'legacy adult DOB and assurance untouched by the gate', '1995-05-05/declared/backfill_metadata', (select a.date_of_birth::text || '/' || a.assurance_level || '/' || a.source from public.user_age a where user_id = '11111111-1111-1111-1111-111111111111'));
select public.t_gate('minor@test', null, 'NG') as g2 \gset
select public.t_s('G05c', 'legacy', 'legacy 16 year old is evaluated under the new policy: blocked, NOT deleted', 'blocked_age/1', (select v ->> 'decision' from public.t_last where k = 'last') || '/' || (select count(*)::text from auth.users where id = '22222222-2222-2222-2222-222222222222'));
select public.t_s('G06', 'legacy', 'legacy metadata untouched', '1995-05-05', (select raw_user_meta_data ->> 'date_of_birth' from auth.users where id = '11111111-1111-1111-1111-111111111111'));
select public.t_s('G07', 'legacy', 'legacy characters and sessions untouched', '2/1', (select count(*)::text from public.characters where owner_id = '11111111-1111-1111-1111-111111111111') || '/' || (select count(*)::text from public.sessions where user_id = '11111111-1111-1111-1111-111111111111'));

-- ---------- 7. RLS / API capabilities with enforcement ON ----------
select public.t_s('A01', 'capabilities', 'eligible adult sees own and public characters', '2', public.t_cnt('11111111-1111-1111-1111-111111111111', 'authenticated', 'select id from public.characters'));
select public.t_s('A02', 'capabilities', 'eligible adult can create a character', 'allowed', case when public.t_dml('11111111-1111-1111-1111-111111111111', 'authenticated', $q$insert into public.characters (owner_id, name, visibility) values (auth.uid(), 'new', 'private')$q$) like 'OK:%' then 'allowed' else 'blocked' end);
select public.t_s('A03', 'capabilities', 'blocked 16 year old sees no characters, not even public ones', '0', public.t_cnt('22222222-2222-2222-2222-222222222222', 'authenticated', 'select id from public.characters'));
select public.t_s('A04', 'capabilities', 'blocked user cannot create a character', 'blocked', case when public.t_dml('22222222-2222-2222-2222-222222222222', 'authenticated', $q$insert into public.characters (owner_id, name, visibility) values (auth.uid(), 'x', 'private')$q$) like 'ERR:%' then 'blocked' else 'allowed' end);
select public.t_s('A05', 'capabilities', 'blocked user cannot open a chat session', 'blocked', case when public.t_dml('22222222-2222-2222-2222-222222222222', 'authenticated', $q$insert into public.sessions (user_id, character_id) values (auth.uid(), 'c1111111-0000-0000-0000-000000000002')$q$) like 'ERR:%' then 'blocked' else 'allowed' end);
select public.t_s('A06', 'capabilities', 'signed out visitor sees no public characters while enforcement is on', '0', public.t_cnt(null, 'anon', 'select id from public.characters'));
select public.t_s('A07', 'capabilities', 'user without DOB sees nothing', '0', public.t_cnt('33333333-3333-3333-3333-333333333333', 'authenticated', 'select id from public.characters'));
select public.t_s('A08', 'capabilities', 'blocked user is refused by proactive function', 'blocked', case when public.t_q('22222222-2222-2222-2222-222222222222', 'authenticated', $q$select public.proactive_cancel('00000000-0000-0000-0000-000000000000'::uuid)$q$) like '%age_policy_blocked%' then 'blocked' else 'not-blocked' end);
select public.t_s('A09', 'capabilities', 'protected tables are not directly readable', 'blocked', case when public.t_q('11111111-1111-1111-1111-111111111111', 'authenticated', 'select * from public.user_age') like 'ERR:%' then 'blocked' else 'readable' end);
select public.t_s('A10', 'capabilities', 'user cannot edit a stored DOB', 'blocked', case when public.t_dml('11111111-1111-1111-1111-111111111111', 'authenticated', $q$update public.user_age set date_of_birth = '2000-01-01'$q$) like 'ERR:%' then 'blocked' else 'allowed' end);
select public.t_s('A11', 'capabilities', 'server API gate: wrong secret is refused', 'blocked', case when public.t_q(null, 'anon', $q$select public.policy_check_server('wrong-wrong-wrong-wrong-wrong-0', '11111111-1111-1111-1111-111111111111', 'NG', 'api')$q$) like 'ERR:%' then 'blocked' else 'allowed' end);
select public.t_s('A12', 'capabilities', 'server API gate: precheck refuses without the secret', 'blocked', case when public.t_q(null, 'anon', $q$select public.policy_precheck_server('wrong-wrong-wrong-wrong-wrong-0', '1990-01-01', 'NG', null)$q$) like 'ERR:%' then 'blocked' else 'allowed' end);
select public.t_s('A13', 'capabilities', 'server API gate: precheck of Vietnam says blocked_region and enforced', 'blocked_region/true',
  (public.policy_precheck_server(public.t_sec(), public.t_dobyo(30), 'VN', null) ->> 'decision') || '/' || (public.policy_precheck_server(public.t_sec(), public.t_dobyo(30), 'VN', null) ->> 'enforced'));
select public.t_s('A14', 'capabilities', 'server API gate: precheck of an adult in Nigeria says allow', 'allow', public.policy_precheck_server(public.t_sec(), public.t_dobyo(30), 'NG', null) ->> 'decision');

-- ---------- 7b. the main RLS gate (age_policy_gate) on its own ----------
-- These tables have NO capability policy. The restrictive age_policy_gate policy is the only thing that stops a blocked
-- user reading their own rows. If someone removes that gate, X01 to X04 fail (run.sh proves this with a mutation build).
insert into public.feedback (user_id) values ('22222222-2222-2222-2222-222222222222'), ('11111111-1111-1111-1111-111111111111');
insert into public.memory_settings (user_id) values ('22222222-2222-2222-2222-222222222222'), ('11111111-1111-1111-1111-111111111111');
insert into public.proactive_settings (user_id) values ('22222222-2222-2222-2222-222222222222'), ('11111111-1111-1111-1111-111111111111');
insert into public.scheduled_messages (user_id, status) values ('22222222-2222-2222-2222-222222222222', 'pending'), ('11111111-1111-1111-1111-111111111111', 'pending');
select public.t_s('X01', 'main RLS gate', 'blocked user cannot read their own feedback row', '0', public.t_cnt('22222222-2222-2222-2222-222222222222', 'authenticated', 'select user_id from public.feedback'));
select public.t_s('X02', 'main RLS gate', 'blocked user cannot read their own memory settings', '0', public.t_cnt('22222222-2222-2222-2222-222222222222', 'authenticated', 'select user_id from public.memory_settings'));
select public.t_s('X03', 'main RLS gate', 'blocked user cannot read their own proactive settings', '0', public.t_cnt('22222222-2222-2222-2222-222222222222', 'authenticated', 'select user_id from public.proactive_settings'));
select public.t_s('X04', 'main RLS gate', 'blocked user cannot read their own scheduled messages', '0', public.t_cnt('22222222-2222-2222-2222-222222222222', 'authenticated', 'select user_id from public.scheduled_messages'));
select public.t_s('X05', 'main RLS gate', 'control: the eligible adult still reads their own rows in all four tables', '1/1/1/1',
  public.t_cnt('11111111-1111-1111-1111-111111111111', 'authenticated', 'select user_id from public.feedback where user_id = auth.uid()') || '/' ||
  public.t_cnt('11111111-1111-1111-1111-111111111111', 'authenticated', 'select user_id from public.memory_settings where user_id = auth.uid()') || '/' ||
  public.t_cnt('11111111-1111-1111-1111-111111111111', 'authenticated', 'select user_id from public.proactive_settings where user_id = auth.uid()') || '/' ||
  public.t_cnt('11111111-1111-1111-1111-111111111111', 'authenticated', 'select user_id from public.scheduled_messages where user_id = auth.uid()'));
select public.t_s('X06', 'main RLS gate', 'a restrictive age_policy_gate (for all commands, RLS enabled) exists on each of the 13 intended protected tables', 'character_drafts,character_memories,characters,conversation_summaries,feedback,memory_settings,memory_shares,messages,proactive_character_settings,proactive_settings,reports,scheduled_messages,sessions',
  (select coalesce(string_agg(p.tablename, ',' order by p.tablename collate "C"), '') from pg_policies p
     join pg_class c on c.relname = p.tablename and c.relnamespace = 'public'::regnamespace
    where p.schemaname = 'public' and p.policyname = 'age_policy_gate' and p.permissive = 'RESTRICTIVE' and p.cmd = 'ALL' and c.relrowsecurity));

-- ---------- 8. provider restrictions ----------
select public.t_s('V01', 'providers', 'adult providers are those marked allowed for adults', 'cartesia,gemini,groq',
  (select string_agg(x, ',' order by x) from jsonb_array_elements_text(public.t_dec(public.t_id('r01@test')) -> 'providers') x));
select public.t_s('V02', 'providers', 'blocked user gets no provider', '0', (select count(*)::text from jsonb_array_elements_text(public.t_dec('22222222-2222-2222-2222-222222222222', 'NG') -> 'providers')));
select public.t_s('V03', 'providers', 'shipped provider terms: none confirmed for minors', '0', (select count(*)::text from public.policy_settings ps, jsonb_each(ps.provider_terms) e where ps.id and ((e.value ->> 'minors_allowed') = 'true' or (e.value ->> 'status') = 'confirmed')));
update public.jurisdiction_policy set provider_restrictions = '{"gemini": false}'::jsonb where scope_code = 'NG' and superseded_at is null;
select public.t_s('V04', 'providers', 'a country can switch one provider off (NG: gemini)', 'cartesia,groq',
  (select string_agg(x, ',' order by x) from jsonb_array_elements_text(public.t_dec(public.t_id('r01@test')) -> 'providers') x));

-- ---------- 9. enforcement modes ----------
update public.policy_settings set enforcement_mode = 'off';
select public.t_s('M01', 'modes', 'mode off: a Vietnam signup is created exactly like today', 'created', public.t_signup('m01@test', public.t_meta(public.t_dobyo(30)::text, 'VN')));
select public.t_s('M02', 'modes', 'mode off: nothing persisted for it', '0', (select count(*)::text from public.user_age where user_id = public.t_id('m01@test')));
select public.t_s('M03', 'modes', 'mode off: the legacy 16 year old sees the public character exactly like today (nothing enforced)', '1', public.t_cnt('22222222-2222-2222-2222-222222222222', 'authenticated', 'select id from public.characters'));
update public.policy_settings set enforcement_mode = 'log';
select public.t_s('M04', 'modes', 'mode log: an under-age signup is created (log mode never rejects)', 'created', public.t_signup('m02@test', public.t_meta(public.t_dobyo(15)::text, 'NG')));
select public.t_s('M05', 'modes', 'mode log: and nothing is persisted for it', '0', (select count(*)::text from public.user_age where user_id = public.t_id('m02@test')));
update public.policy_settings set enforcement_mode = 'on';
select public.t_s('M06', 'modes', 'back to on: the same under-age signup is rejected', 'rejected:age_policy_rejected', public.t_signup('m03@test', public.t_meta(public.t_dobyo(15)::text, 'NG')));
update public.policy_settings set enforcement_mode = 'off';
select public.t_s('M07', 'modes', 'non-admin cannot change the mode', 'blocked', case when public.t_q('22222222-2222-2222-2222-222222222222', 'authenticated', $q$select public.admin_set_enforcement_mode('on')$q$) like 'ERR:%' then 'blocked' else 'allowed' end);
select public.t_s('M08', 'modes', 'mode is off at the end of the run', 'off', (select enforcement_mode from public.policy_settings where id));
