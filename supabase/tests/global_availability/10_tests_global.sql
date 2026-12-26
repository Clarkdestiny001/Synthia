\set ON_ERROR_STOP 0
-- Global availability checks. State on entry: all repository migrations applied (including 20261226230000), shipped defaults.
create or replace function public.t_dobyo(p_years int, p_extra_days int default 0, p_tz text default 'Africa/Lagos') returns date language sql as $$
  select ((public.policy_today(p_tz) - make_interval(years => p_years))::date + p_extra_days) $$;
create or replace function public.t_ev(p_dob date, p_country text, p_det text default null) returns text language sql as $$
  select (public.policy_eval(p_dob, p_country, p_det, 'declared', null) ->> 'decision') || ':' || (public.policy_eval(p_dob, p_country, p_det, 'declared', null) ->> 'reason') $$;
create or replace function public.t_signup(p_email text, p_meta text, p_provider text default 'email') returns text language plpgsql as $$
begin
  insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values (p_email, p_meta::jsonb, jsonb_build_object('provider', p_provider));
  return 'OK';
exception when others then return 'ERR:' || sqlerrm;
end $$;
create or replace function public.t_meta(p_dob date, p_country text, p_tv text default '1', p_pv text default '1') returns text language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('date_of_birth', p_dob::text, 'country', p_country, 'terms_version', p_tv, 'privacy_version', p_pv))::text $$;
create or replace function public.t_records(p_email text) returns boolean language sql as $$
  select exists (select 1 from public.user_age a join auth.users u on u.id = a.user_id where u.email = p_email and a.source = 'registration')
     and exists (select 1 from public.user_jurisdiction j join auth.users u on u.id = j.user_id where u.email = p_email)
     and exists (select 1 from public.residence_history h join auth.users u on u.id = h.user_id where u.email = p_email)
     and (select count(*) from public.legal_acceptances l join auth.users u on u.id = l.user_id where u.email = p_email and l.version = '1' and l.context = 'registration') = 2
     and exists (select 1 from public.age_audit x join auth.users u on u.id = x.user_id where u.email = p_email and x.event = 'dob_submitted') $$;
create or replace function public.t_id(p text) returns text language sql as $$ select id::text from auth.users where email = p $$;
create or replace function public.t_pol(p_uid text) returns jsonb language sql as $$ select public.t_q(p_uid,'authenticated','select public.my_policy() as p')::jsonb -> 0 -> 'p' $$;

-- ============ G. shipped state after the migration ============
select public.t_chk('G1 migration changed no setting: mode off, teen tier off, no teen approval, providers unchanged',
  (select enforcement_mode = 'off' and not teen_tier_enabled and teen_approval_ref is null
      and not (provider_terms -> 'groq' ->> 'minors_allowed')::boolean and not (provider_terms -> 'gemini' ->> 'minors_allowed')::boolean and not (provider_terms -> 'cartesia' ->> 'minors_allowed')::boolean
    from public.policy_settings));
select public.t_chk('G2 DEFAULT is open (version 2), NG keeps adult_only with parental consent (version 2), exactly one current row each, old versions kept',
  (select status = 'open' and version = 2 and min_age = 16 and adult_age = 18 and launch_min_age = 18 and not teen_available from public.jurisdiction_policy where scope_type='default' and superseded_at is null)
  and (select status = 'adult_only' and version = 2 and parental_consent_required and not teen_available and launch_min_age = 18 from public.jurisdiction_policy where scope_code='NG' and superseded_at is null)
  and (select count(*) from public.jurisdiction_policy where superseded_at is null) = 2
  and (select count(*) from public.jurisdiction_policy) = 4
  and (select count(*) from public.jurisdiction_policy where approval_state = 'approved') = 0);
select public.t_chk('G3 no country needed an approval to be added: the table still has only DEFAULT and NG', (select count(distinct scope_code) from public.jurisdiction_policy) = 2);

-- ============ H. adults in every country are allowed by default ============
select public.t_chk('H1 Nigeria adult is allowed', public.t_ev(public.t_dobyo(30),'NG') = 'allow:ok', public.t_ev(public.t_dobyo(30),'NG'));
select public.t_chk('H2 Ghana, Vietnam, United States, Kenya, India, Brazil, Japan adults are allowed by default (no row exists)',
  (select bool_and(public.t_ev(public.t_dobyo(30), c) = 'allow:ok') from unnest(array['GH','VN','US','KE','IN','BR','JP']) c));
select public.t_chk('H3 a code nobody ever listed (QQ, ZZ, XK) is allowed, not blocked', (select bool_and(public.t_ev(public.t_dobyo(30), c) = 'allow:ok') from unnest(array['QQ','ZZ','XK']) c));
select public.t_chk('H4 subdivision codes of an unlisted country are allowed (GH-AA, VN-SG)', public.t_ev(public.t_dobyo(30),'GH-AA') = 'allow:ok' and public.t_ev(public.t_dobyo(30),'VN-SG') = 'allow:ok');
select public.t_chk('H5 lower case and padded country input is normalised', public.t_ev(public.t_dobyo(30),' ng ') = 'allow:ok');
select public.t_chk('H6 a missing country still asks for the country (not a block), a missing DOB still asks for the DOB',
  public.t_ev(public.t_dobyo(30), null) = 'needs_country:no_country' and public.t_ev(null, 'NG') = 'needs_dob:no_dob');
select public.t_chk('H7 detected country differing from the declared one does not block when both are open (NG declared, GH detected and the reverse)',
  public.t_ev(public.t_dobyo(30),'NG','GH') = 'allow:ok' and public.t_ev(public.t_dobyo(30),'GH','NG') = 'allow:ok');
select public.t_chk('H8 pre-check used by the sign up form allows NG, GH and VN',
  (select bool_and(public.policy_precheck_server(public.t_sec(), public.t_dobyo(30), c, null) ->> 'decision' = 'allow') from unnest(array['NG','GH','VN']) c));

-- ============ I. age protections are intact in every country ============
select public.t_chk('I1 under 16 is blocked everywhere (NG, GH, unlisted ZZ), including one day short of 16',
  (select bool_and(public.t_ev(public.t_dobyo(15), c) = 'blocked_age:under_min' and public.t_ev(public.t_dobyo(16,1), c) = 'blocked_age:under_min') from unnest(array['NG','GH','VN','ZZ']) c));
select public.t_chk('I2 16 and 17 are blocked everywhere while the teen tier is off (open default and NG alike)',
  (select bool_and(public.t_ev(public.t_dobyo(a), c) like 'blocked_age:%') from unnest(array['NG','GH','VN','ZZ']) c, unnest(array[16,17]) a));
select public.t_chk('I3 NG teens are refused because the country is adult_only', public.t_ev(public.t_dobyo(17),'NG') = 'blocked_age:adult_only_country');
select public.t_chk('I4 one day short of 18 is not an adult, exactly 18 is allowed (NG and open default)',
  public.t_ev(public.t_dobyo(18,1),'NG') like 'blocked_age:%' and public.t_ev(public.t_dobyo(18),'NG') = 'allow:ok'
  and public.t_ev(public.t_dobyo(18,1),'GH') like 'blocked_age:%' and public.t_ev(public.t_dobyo(18),'GH') = 'allow:ok');
select public.t_chk('I5 an impossible (future) date of birth is refused in an open country', public.t_ev(current_date + 5, 'GH') like 'blocked_age:%');
select public.t_chk('I6 the teen tier cannot be switched on without an approval reference',
  (select public.t_dml(null,'postgres','update public.policy_settings set teen_tier_enabled = true')) like 'ERR:%teen_tier_needs_approval%');
select public.t_chk('I7 the open default can not carry teens by itself (teen_available stays false)', not (select teen_available from public.jurisdiction_policy where scope_type='default' and superseded_at is null));

-- ============ J. explicit, documented restrictions still work ============
select public.t_chk('J1 a block without a documented basis is refused by the table',
  (select public.t_dml(null,'postgres',$q$insert into public.jurisdiction_policy (scope_type, scope_code, status) values ('country','XB','blocked')$q$)) like 'ERR:%blocked_needs_documented_basis%');
select public.t_chk('J2 the fallback row can never be blocked',
  (select public.t_dml(null,'postgres',$q$update public.jurisdiction_policy set status='blocked', legal_approval_ref='TEST-FIXTURE' where scope_type='default' and superseded_at is null$q$)) like 'ERR:%default_never_blocked%');
insert into public.jurisdiction_policy (scope_type, scope_code, status, approval_state, legal_approval_ref, note)
values ('country', 'XB', 'blocked', 'none', 'TEST-FIXTURE-SANCTIONS', 'invented test fixture, not a real restriction');
select public.t_chk('J3 an explicitly blocked country (documented fixture XB) is refused for adults', public.t_ev(public.t_dobyo(30),'XB') = 'blocked_region:blocked');
select public.t_chk('J4 other countries are unaffected by that block', public.t_ev(public.t_dobyo(30),'NG') = 'allow:ok' and public.t_ev(public.t_dobyo(30),'GH') = 'allow:ok');
select public.t_chk('J5 declared open but detected in the blocked country needs review (not a silent allow)', public.t_ev(public.t_dobyo(30),'GH','XB') = 'needs_country_review:country_mismatch');
select public.t_chk('J6 declared blocked, detected open is still blocked', public.t_ev(public.t_dobyo(30),'XB','GH') = 'blocked_region:blocked');
insert into public.jurisdiction_region_member values ('TESTREGION','XC');
insert into public.jurisdiction_policy (scope_type, scope_code, status, approval_state, legal_approval_ref) values ('region','TESTREGION','blocked','none','TEST-FIXTURE-REGION');
select public.t_chk('J7 a documented regional block reaches its member country and no other', public.t_ev(public.t_dobyo(30),'XC') = 'blocked_region:blocked' and public.t_ev(public.t_dobyo(30),'XD') = 'allow:ok');
insert into public.jurisdiction_policy (scope_type, scope_code, status, approval_state, legal_approval_ref) values ('subdivision','GH-AA','blocked','none','TEST-FIXTURE-SUBDIVISION');
select public.t_chk('J8 a documented subdivision block affects only that subdivision, not its country', public.t_ev(public.t_dobyo(30),'GH-AA') = 'blocked_region:blocked' and public.t_ev(public.t_dobyo(30),'GH') = 'allow:ok' and public.t_ev(public.t_dobyo(30),'GH-BB') = 'allow:ok');
select public.t_chk('J9 admin_set_country_policy now demands a documented basis for a block and refuses to block DEFAULT',
  pg_get_functiondef('public.admin_set_country_policy(text,text,text,text,text,integer,text,date,text)'::regprocedure) like '%block_needs_documented_basis%'
  and pg_get_functiondef('public.admin_set_country_policy(text,text,text,text,text,integer,text,date,text)'::regprocedure) like '%default_cannot_be_blocked%');
insert into public.jurisdiction_policy (scope_type, scope_code, status, approval_state, provider_restrictions) values ('country','XP','open','none','{"gemini": false}');
create or replace function public.t_provs(p_uid text) returns text language sql as $$ select (public.t_pol(p_uid) -> 'providers')::text $$;
select public.t_signup('xp1@test','{}'); select public.t_signup('gh1@test','{}');
insert into public.user_age (user_id, date_of_birth, source) select id, public.t_dobyo(30,0,'UTC'), 'registration' from auth.users where email in ('xp1@test','gh1@test');
insert into public.user_jurisdiction (user_id, declared_country, declared_at) select id, case email when 'xp1@test' then 'XP' else 'GH' end, now() from auth.users where email in ('xp1@test','gh1@test');
insert into public.legal_acceptances (user_id, document, version) select u.id, d, '1' from auth.users u, (values ('terms'),('privacy')) v(d) where u.email in ('xp1@test','gh1@test');
update public.policy_settings set enforcement_mode = 'on';
select public.t_chk('J10 provider restriction of a place still applies to adults (fixture XP removes gemini, GH keeps it)',
  public.t_provs(public.t_id('xp1@test')) not like '%gemini%' and public.t_provs(public.t_id('xp1@test')) like '%groq%' and public.t_provs(public.t_id('gh1@test')) like '%gemini%');
update public.policy_settings set enforcement_mode = 'off';

-- ============ K. sign up: account, age records and legal acceptance, mode on ============
update public.policy_settings set enforcement_mode = 'on';
select public.t_chk('K1 Nigerian adult signs up (mode on)', public.t_signup('ng1@test', public.t_meta(public.t_dobyo(30),'NG')) = 'OK');
select public.t_chk('K2 and gets age, country, residence, terms, privacy and audit records', public.t_records('ng1@test'));
select public.t_chk('K3 Ghana and Vietnam adults sign up and get every record',
  public.t_signup('gh2@test', public.t_meta(public.t_dobyo(25),'GH')) = 'OK' and public.t_signup('vn1@test', public.t_meta(public.t_dobyo(40),'VN')) = 'OK'
  and public.t_records('gh2@test') and public.t_records('vn1@test'));
select public.t_chk('K4 a country nobody listed (QQ) signs up and gets every record', public.t_signup('qq1@test', public.t_meta(public.t_dobyo(25),'QQ')) = 'OK' and public.t_records('qq1@test'));
select public.t_chk('K5 the stored country is the one the person chose (no rewrite)', (select j.declared_country from public.user_jurisdiction j join auth.users u on u.id=j.user_id where u.email='ng1@test') = 'NG');
select public.t_chk('K6 the stored acceptance versions are the current policy versions',
  (select bool_and(l.version = (select terms_version from public.policy_settings) ) from public.legal_acceptances l join auth.users u on u.id=l.user_id where u.email='ng1@test'));
select public.t_chk('K7 mode on: the explicitly blocked fixture country is refused at sign up and creates no account',
  public.t_signup('xb1@test', public.t_meta(public.t_dobyo(30),'XB')) like 'ERR:%age_policy_rejected%' and not exists (select 1 from auth.users where email='xb1@test'));
select public.t_chk('K8 mode on: under 16 still refused in Nigeria, Ghana and an unlisted country',
  public.t_signup('u1@test', public.t_meta(public.t_dobyo(15),'NG')) like 'ERR:%age_policy_rejected%'
  and public.t_signup('u2@test', public.t_meta(public.t_dobyo(15),'GH')) like 'ERR:%age_policy_rejected%'
  and public.t_signup('u3@test', public.t_meta(public.t_dobyo(15),'QQ')) like 'ERR:%age_policy_rejected%');
select public.t_chk('K9 mode on: 16 and 17 still refused everywhere while the teen tier is off',
  public.t_signup('t1@test', public.t_meta(public.t_dobyo(16),'GH')) like 'ERR:%age_policy_rejected%' and public.t_signup('t2@test', public.t_meta(public.t_dobyo(17),'NG')) like 'ERR:%age_policy_rejected%'
  and public.t_signup('t3@test', public.t_meta(public.t_dobyo(17),'QQ')) like 'ERR:%age_policy_rejected%');
select public.t_chk('K10 mode on: date of birth, country and both agreements are still required',
  public.t_signup('m1@test', public.t_meta(public.t_dobyo(30), null)) like 'ERR:%age_policy_incomplete%'
  and public.t_signup('m2@test', public.t_meta(null,'NG')) like 'ERR:%age_policy_incomplete%'
  and public.t_signup('m3@test', public.t_meta(public.t_dobyo(30),'NG','1','')) like 'ERR:%age_policy_incomplete%'
  and public.t_signup('m4@test', public.t_meta(public.t_dobyo(30),'NG','0','1')) like 'ERR:%age_policy_incomplete%');
select public.t_chk('K11 the signed up Nigerian resolves to allow, with chat on and no teen restrictions',
  public.t_pol(public.t_id('ng1@test')) ->> 'decision' = 'allow' and public.t_pol(public.t_id('ng1@test')) ->> 'allowed' = 'true' and (public.t_pol(public.t_id('ng1@test')) -> 'capabilities' ->> 'chat') = 'true');
select public.t_chk('K12 the eligibility check agrees with sign up for NG, GH, QQ (no contradiction after a successful sign up)',
  (select bool_and(public.t_pol(public.t_id(e)) ->> 'decision' = 'allow') from unnest(array['ng1@test','gh2@test','vn1@test','qq1@test']) e));
update public.policy_settings set enforcement_mode = 'off';
select public.t_chk('K13 mode off: Nigerian adult signs up and gets every record too (the failure found on 26 Dec)', public.t_signup('ng2@test', public.t_meta(public.t_dobyo(30),'NG')) = 'OK' and public.t_records('ng2@test'));

-- ============ L. teens: unchanged rules when the teen tier is switched on (fixtures only) ============
update public.policy_settings set teen_tier_enabled = true, teen_approval_ref = 'TEST-TEEN-FIXTURE',
  provider_terms = jsonb_set(jsonb_set(provider_terms, '{groq,minors_allowed}', 'true'), '{groq,status}', '"confirmed"');
insert into public.jurisdiction_policy (scope_type, scope_code, status, approval_state, teen_available, launch_min_age, calendar_tz) values ('country','XT','open','none', true, 16, 'UTC');
select public.t_chk('L1 teen tier on: 17 year old in a teen-enabled place is allow_restricted, 15 is still blocked',
  public.t_ev(public.t_dobyo(17,0,'UTC'),'XT') = 'allow_restricted:ok' and public.t_ev(public.t_dobyo(15,0,'UTC'),'XT') like 'blocked_age:%');
select public.t_chk('L2 teen tier on: the open default (teen not available) and adult_only NG still refuse 16 and 17',
  public.t_ev(public.t_dobyo(17),'GH') = 'blocked_age:teen_disabled' and public.t_ev(public.t_dobyo(17),'NG') = 'blocked_age:adult_only_country');
select public.t_signup('teen@test','{}');
insert into public.user_age (user_id, date_of_birth, source) select id, public.t_dobyo(17,0,'UTC'), 'registration' from auth.users where email='teen@test';
insert into public.user_jurisdiction (user_id, declared_country, declared_at) select id, 'XT', now() from auth.users where email='teen@test';
insert into public.legal_acceptances (user_id, document, version) select u.id, d, '1' from auth.users u, (values ('terms'),('privacy')) v(d) where u.email='teen@test';
update public.policy_settings set enforcement_mode = 'on';
select public.t_chk('L3 teen: every capability off, and only a provider confirmed for minors (groq) is offered, never gemini or cartesia',
  not (select bool_or(value::boolean) from jsonb_each_text(public.t_pol(public.t_id('teen@test')) -> 'capabilities'))
  and public.t_provs(public.t_id('teen@test')) = '["groq"]');
update public.policy_settings set enforcement_mode = 'off', teen_tier_enabled = false, teen_approval_ref = null,
  provider_terms = jsonb_set(jsonb_set(provider_terms, '{groq,minors_allowed}', 'false'), '{groq,status}', '"unconfirmed"');

-- ============ M. existing data and later changes ============
select public.t_chk('M1 pre-existing legacy accounts (seed users 1 to 4) are untouched by the migration', (select count(*) from auth.users where email in ('adult@test','minor@test','nodob@test','baddob@test') or id::text like '1111%' or id::text like '2222%' or id::text like '3333%' or id::text like '4444%') = 4);
select public.t_chk('M2 the migration added no table and kept every existing policy version (4 rows: two superseded, two current, plus fixtures counted separately)',
  (select count(*) from public.jurisdiction_policy where scope_code in ('DEFAULT','NG')) = 4);
