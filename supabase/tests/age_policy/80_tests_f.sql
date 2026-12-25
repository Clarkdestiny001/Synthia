-- ============ L. fail closed, proactive capability, country validation, scheduler fail-closed ============
-- Runs after suites A to K in the same disposable database. Everything here is invented fixture data.
-- Countries ZX (open, all adult capabilities) and ZY (open, adult proactive switched off) are test fixtures.

insert into public.jurisdiction_policy (scope_type, scope_code, status, approval_state, legal_approval_ref, launch_min_age, calendar_tz, note, capability_overrides)
values ('country', 'ZX', 'open', 'approved', 'TEST-FIXTURE-ZX', 18, 'UTC', 'fixture', '{}'::jsonb),
       ('country', 'ZY', 'open', 'approved', 'TEST-FIXTURE-ZY', 18, 'UTC', 'fixture', '{"adult": {"proactive": false}}'::jsonb);
select public.t_signup('fb@test', '{}', 'email');   -- adult, eligible for everything
select public.t_signup('fc@test', '{}', 'email');   -- adult, eligible for chat but proactive is switched off in ZY
select public.t_signup('fd@test', '{}', 'email');   -- 15 years old, never eligible
insert into public.user_age (user_id, date_of_birth, source) select id, public.t_dobyo(30,0,'UTC'), 'registration' from auth.users where email in ('fb@test','fc@test');
insert into public.user_age (user_id, date_of_birth, source) select id, public.t_dobyo(15,0,'UTC'), 'registration' from auth.users where email = 'fd@test';
insert into public.user_jurisdiction (user_id, declared_country, declared_at) select id, case when email = 'fc@test' then 'ZY' else 'ZX' end, now() from auth.users where email in ('fb@test','fc@test','fd@test');
insert into public.legal_acceptances (user_id, document, version) select u.id, d, '1' from auth.users u, (values ('terms'),('privacy')) v(d) where u.email in ('fb@test','fc@test','fd@test');
insert into public.sessions (id, user_id) select ('f1000000-0000-0000-0000-00000000000' || n)::uuid, id from auth.users, (values (1, 'fb@test'), (2, 'fc@test'), (3, 'fd@test')) v(n, e) where email = e;
-- Each person talks to a character of their own, so a scheduled message built from the session is consistent (see scheduler_context).
insert into public.characters (id, owner_id, name, visibility) select ('cf000000-0000-0000-0000-00000000000' || n)::uuid, id, 'FOwn' || n, 'private' from auth.users, (values (1, 'fb@test'), (2, 'fc@test'), (3, 'fd@test')) v(n, e) where email = e;
update public.sessions set character_id = ('cf000000-0000-0000-0000-00000000000' || right(id::text, 1))::uuid where id::text like 'f1000000-%';
insert into public.feedback (user_id) select id from auth.users where email = 'fb@test';
create or replace function public.t_fid(p text) returns text language sql as $$ select id::text from auth.users where email = p $$;
-- three gate functions as one string: gate/cap(proactive)/allows(proactive)
create or replace function public.t_gates(p_email text) returns text language sql as $$
  select (public.t_q(public.t_fid(p_email), 'authenticated', 'select public.age_gate_ok() as v') = '[{"v":true}]')::text || '/' ||
         (public.t_q(public.t_fid(p_email), 'authenticated', $q$select public.age_cap_ok('proactive') as v$q$) = '[{"v":true}]')::text || '/' ||
         public.policy_allows_user(public.t_fid(p_email)::uuid, 'proactive')::text $$;

-- ---- Critical 1: modes ----
update public.policy_settings set enforcement_mode = 'off';
select public.t_chk('L01 mode off allows all three gate functions, even for a user who would be blocked',
  public.t_gates('fb@test') = 'true/true/true' and public.t_gates('fd@test') = 'true/true/true');
update public.policy_settings set enforcement_mode = 'log';
select public.t_chk('L02 mode log allows all three gate functions, even for a user who would be blocked',
  public.t_gates('fb@test') = 'true/true/true' and public.t_gates('fd@test') = 'true/true/true');
update public.policy_settings set enforcement_mode = 'on';
select public.t_chk('L03 mode on: eligible adult allowed, under-age user denied by all three functions',
  public.t_gates('fb@test') = 'true/true/true' and public.t_gates('fd@test') = 'false/false/false');
select public.t_chk('L04 mode on: user eligible for chat but without the proactive capability passes the gate, fails the proactive checks',
  public.t_gates('fc@test') = 'true/false/false'
  and public.t_q(public.t_fid('fc@test'), 'authenticated', $q$select public.age_cap_ok('chat') as v$q$) = '[{"v":true}]');

-- the settings row is missing
delete from public.policy_settings;
select public.t_chk('L05 settings row MISSING: all three gate functions deny, even for an eligible adult', public.t_gates('fb@test') = 'false/false/false');
select public.t_chk('L06 settings row MISSING: a user cannot read their own protected row (the RLS gate fails closed)',
  public.t_q(public.t_fid('fb@test'), 'authenticated', 'select user_id from public.feedback') = '[]');
select public.t_chk('L07 settings row MISSING: the capability check for another capability (chat) also denies',
  public.t_q(public.t_fid('fb@test'), 'authenticated', $q$select public.age_cap_ok('chat') as v$q$) = '[{"v":false}]');
-- admin function with no settings row must not claim success and must not leave an audit record
select count(*) as audit_before from public.age_audit where event = 'enforcement_mode_changed' \gset
select public.t_q('11111111-1111-1111-1111-111111111111', 'authenticated', $q$select public.admin_set_enforcement_mode('on') as r$q$) as missing_res \gset
select public.t_chk('L08 admin_set_enforcement_mode with ZERO rows to update raises an error, does not report success',
  :'missing_res' like 'ERR:%policy_settings_not_updated%' and :'missing_res' not like '%"ok"%');
select public.t_chk('L09 the failed admin call left no audit record', (select count(*) from public.age_audit where event = 'enforcement_mode_changed') = :audit_before);

-- restore a row, then make the mode NULL and invalid by removing the table constraints (disposable database only)
insert into public.policy_settings (id, enforcement_mode) values (true, 'on');
alter table public.policy_settings drop constraint policy_settings_enforcement_mode_check;
alter table public.policy_settings alter column enforcement_mode drop not null;
update public.policy_settings set enforcement_mode = null;
select public.t_chk('L10 mode NULL: all three gate functions deny, even for an eligible adult', public.t_gates('fb@test') = 'false/false/false');
select public.t_chk('L11 mode NULL: the RLS gate hides the user''s own protected row',
  public.t_q(public.t_fid('fb@test'), 'authenticated', 'select user_id from public.feedback') = '[]');
update public.policy_settings set enforcement_mode = 'maybe';
select public.t_chk('L12 mode INVALID: all three gate functions deny, even for an eligible adult', public.t_gates('fb@test') = 'false/false/false');
update public.policy_settings set enforcement_mode = 'ON';
select public.t_chk('L13 mode INVALID (wrong case): denied, not treated as on or off', public.t_gates('fb@test') = 'false/false/false');
-- two settings rows is also a configuration error
alter table public.policy_settings drop constraint policy_settings_pkey;
update public.policy_settings set enforcement_mode = 'off';
insert into public.policy_settings (id, enforcement_mode) values (true, 'off');
select public.t_chk('L14 TWO settings rows: denied', public.t_gates('fb@test') = 'false/false/false');
delete from public.policy_settings;
alter table public.policy_settings add constraint policy_settings_pkey primary key (id);
insert into public.policy_settings (id, enforcement_mode) values (true, 'off');
update public.policy_settings set enforcement_mode = 'off';
alter table public.policy_settings alter column enforcement_mode set not null;
alter table public.policy_settings add constraint policy_settings_enforcement_mode_check check (enforcement_mode in ('off', 'log', 'on'));
select public.t_chk('L15 table restored: one row, mode off, normal behaviour again',
  (select count(*) from public.policy_settings) = 1 and (select enforcement_mode from public.policy_settings) = 'off' and public.t_gates('fd@test') = 'true/true/true');
-- admin function works normally with one row
select public.t_q('11111111-1111-1111-1111-111111111111', 'authenticated', $q$select public.admin_set_enforcement_mode('log') as r$q$) as ok_res \gset
select public.t_chk('L16 admin_set_enforcement_mode with exactly one row succeeds and records the change',
  :'ok_res' like '%"mode": "log"%' and (select enforcement_mode from public.policy_settings) = 'log' and (select count(*) from public.age_audit where event = 'enforcement_mode_changed') = :audit_before + 1);
select public.t_chk('L17 admin_set_enforcement_mode rejects NULL, invalid values and non-admins',
  public.t_q('11111111-1111-1111-1111-111111111111', 'authenticated', $q$select public.admin_set_enforcement_mode(null)$q$) like 'ERR:%bad_mode%'
  and public.t_q('11111111-1111-1111-1111-111111111111', 'authenticated', $q$select public.admin_set_enforcement_mode('maybe')$q$) like 'ERR:%bad_mode%'
  and public.t_q(public.t_fid('fb@test'), 'authenticated', $q$select public.admin_set_enforcement_mode('on')$q$) like 'ERR:%forbidden%'
  and (select enforcement_mode from public.policy_settings) = 'log');
update public.policy_settings set enforcement_mode = 'off';

-- ---- Critical 2: proactive_mark_seen needs the proactive capability ----
update public.policy_settings set enforcement_mode = 'on';
insert into public.scheduled_messages (id, user_id, session_id, status, due_at, sent_at) values
  ('f1000000-0000-0000-0000-0000000000a1', public.t_fid('fb@test')::uuid, 'f1000000-0000-0000-0000-000000000001', 'sent', now(), now()),
  ('f1000000-0000-0000-0000-0000000000a2', public.t_fid('fc@test')::uuid, 'f1000000-0000-0000-0000-000000000002', 'sent', now(), now());
select public.t_dml(public.t_fid('fc@test'), 'authenticated', $q$select public.proactive_mark_seen('f1000000-0000-0000-0000-000000000002')$q$);
select public.t_dml(public.t_fid('fb@test'), 'authenticated', $q$select public.proactive_mark_seen('f1000000-0000-0000-0000-000000000001')$q$);
select public.t_chk('L18 a user who may chat but has no proactive capability cannot mark proactive messages as seen',
  (select seen_at from public.scheduled_messages where id = 'f1000000-0000-0000-0000-0000000000a2') is null);
select public.t_chk('L19 a user with the proactive capability still can',
  (select seen_at from public.scheduled_messages where id = 'f1000000-0000-0000-0000-0000000000a1') is not null);
update public.policy_settings set enforcement_mode = 'off';

-- ---- 3: country administration validation ----
select count(*) as pol_before from public.jurisdiction_policy \gset
create or replace function public.t_cp(p_sql text) returns text language sql as $$ select public.t_q('11111111-1111-1111-1111-111111111111', 'authenticated', p_sql) $$;
select public.t_chk('L20 bad scope type or scope code is rejected (null, wrong shape, wrong default code)',
  public.t_cp($q$select public.admin_set_country_policy(null,'QQ','open','pending',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_scope%'
  and public.t_cp($q$select public.admin_set_country_policy('planet','QQ','open','pending',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_scope%'
  and public.t_cp($q$select public.admin_set_country_policy('country',null,'open','pending',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_scope_code%'
  and public.t_cp($q$select public.admin_set_country_policy('country','   ','open','pending',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_scope_code%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQQ','open','pending',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_scope_code%'
  and public.t_cp($q$select public.admin_set_country_policy('country','Q1','open','pending',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_scope_code%'
  and public.t_cp($q$select public.admin_set_country_policy('default','XX','open','pending',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_scope_code%'
  and public.t_cp($q$select public.admin_set_country_policy('subdivision','QQ','open','pending',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_scope_code%'
  and public.t_cp($q$select public.admin_set_country_policy('region','a b','open','pending',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_scope_code%');
select public.t_chk('L21 bad status or approval state is rejected, including NULL',
  public.t_cp($q$select public.admin_set_country_policy('country','QQ','wide_open','pending',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_status%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQ',null,'pending',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_status%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQ','open','yes',null,18,'UTC',null,'n')$q$) like 'ERR:%bad_approval_state%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQ','open',null,null,18,'UTC',null,'n')$q$) like 'ERR:%bad_approval_state%');
select public.t_chk('L22 an approval needs a legal reference (missing, empty, spaces only)',
  public.t_cp($q$select public.admin_set_country_policy('country','QQ','open','approved',null,18,'UTC',null,'n')$q$) like 'ERR:%legal_reference_required%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQ','open','approved','',18,'UTC',null,'n')$q$) like 'ERR:%legal_reference_required%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQ','open','approved','   ',18,'UTC',null,'n')$q$) like 'ERR:%legal_reference_required%');
select public.t_chk('L23 an approval of a status that lets nobody in (unreviewed, blocked) is rejected',
  public.t_cp($q$select public.admin_set_country_policy('country','QQ','unreviewed','approved','TEST-REF',18,'UTC',null,'n')$q$) like 'ERR:%approval_needs_open_status%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQ','blocked','approved','TEST-REF',18,'UTC',null,'n')$q$) like 'ERR:%approval_needs_open_status%');
select public.t_chk('L24 an unknown or blank time zone is rejected',
  public.t_cp($q$select public.admin_set_country_policy('country','QQ','open','pending',null,18,'Mars/Olympus_Mons',null,'n')$q$) like 'ERR:%bad_timezone%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQ','open','pending',null,18,'',null,'n')$q$) like 'ERR:%bad_timezone%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQ','open','pending',null,18,'not a zone',null,'n')$q$) like 'ERR:%bad_timezone%');
select public.t_chk('L25 launch ages outside 13 to 21, below the minimum age, or below 18 for an adult-only country are rejected',
  public.t_cp($q$select public.admin_set_country_policy('country','QQ','open','pending',null,12,'UTC',null,'n')$q$) like 'ERR:%bad_launch_min_age%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQ','open','pending',null,22,'UTC',null,'n')$q$) like 'ERR:%bad_launch_min_age%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQ','open','pending',null,15,'UTC',null,'n')$q$) like 'ERR:%launch_age_below_minimum_age%'
  and public.t_cp($q$select public.admin_set_country_policy('country','QQ','adult_only','pending',null,17,'UTC',null,'n')$q$) like 'ERR:%adult_only_needs_adult_launch_age%');
select public.t_chk('L26 non-admins are refused first', public.t_q(public.t_fid('fb@test'), 'authenticated', $q$select public.admin_set_country_policy('country','QQ','open','pending',null,18,'UTC',null,'n')$q$) like 'ERR:%forbidden%');
select public.t_chk('L27 none of the rejected calls changed the policy table or wrote an audit record',
  (select count(*) from public.jurisdiction_policy) = :pol_before
  and not exists (select 1 from public.jurisdiction_policy where scope_code = 'QQ')
  and not exists (select 1 from public.age_audit where event = 'country_policy_changed' and details ->> 'scope' like '%QQ%'));
select public.t_cp($q$select public.admin_set_country_policy('country','qq','adult_only','pending',null,18,'Africa/Lagos',null,'valid pending fixture')$q$) as v1 \gset
select public.t_cp($q$select public.admin_set_country_policy('country','QR','restricted','approved','TEST-FIXTURE-QR',18,'UTC',null,'valid approved fixture')$q$) as v2 \gset
select public.t_chk('L28 valid calls succeed; codes are upper-cased; the legal reference is stored trimmed; teen stays off',
  :'v1' like '%"ok": true%' and :'v2' like '%"ok": true%'
  and (select status || '/' || approval_state || '/' || launch_min_age || '/' || calendar_tz || '/' || teen_available from public.jurisdiction_policy where scope_code = 'QQ' and superseded_at is null) = 'adult_only/pending/18/Africa/Lagos/false'
  and (select legal_approval_ref from public.jurisdiction_policy where scope_code = 'QR' and superseded_at is null) = 'TEST-FIXTURE-QR');
select public.t_chk('L29 Vietnam is still not approved by any of this',
  not exists (select 1 from public.jurisdiction_policy where scope_code = 'VN' and approval_state = 'approved'));

-- ---- 4: scheduler fail-closed matrix ----
-- One call simulates the worker for one user: claim, then (treating the message as claimed) context, then deliver.
create or replace function public.t_sched(p_email text) returns text language plpgsql as $$
declare u uuid := public.t_fid(p_email)::uuid; mid uuid := gen_random_uuid(); sess uuid; chr uuid;
        claimed boolean; skipped boolean; ctx text; sent boolean; msgs int; fin text; res jsonb;
begin
  select id, character_id into sess, chr from public.sessions where user_id = u order by id limit 1;
  insert into public.scheduled_messages (id, user_id, character_id, session_id, kind, status, due_at)
  values (mid, u, coalesce(chr, 'c1111111-0000-0000-0000-000000000001'), sess, 'reminder', 'pending', now() - interval '1 minute');
  perform public.scheduler_claim(public.t_sec(), array[mid], 10);
  select status = 'processing', (status = 'pending' and last_error is null and attempts = 0) into claimed, skipped from public.scheduled_messages where id = mid;
  update public.scheduled_messages set status = 'processing', locked_until = now() + interval '2 minutes', attempts = greatest(attempts, 1) where id = mid;
  ctx := case when public.scheduler_context(public.t_sec(), mid) is null then 'null' else 'ok' end;
  res := public.scheduler_deliver(public.t_sec(), mid, 'hello');
  select status = 'sent' into sent from public.scheduled_messages where id = mid;
  select count(*) into msgs from public.messages where schedule_id = mid;
  select status into fin from public.scheduled_messages where id = mid;
  return case when claimed then 'claimed' when skipped then 'skipped' else 'moved' end || ';ctx=' || ctx || ';sent=' || sent || ';msgs=' || msgs || ';final=' || fin;
end $$;

update public.policy_settings set enforcement_mode = 'on';
select public.t_sched('fb@test') as s_ok \gset
select public.t_sched('fd@test') as s_inel \gset
select public.t_sched('fc@test') as s_chat \gset
select public.t_chk('L30 control, mode on: an eligible user with the proactive capability is processed and delivered',
  :'s_ok' ~ '^(claimed|moved);ctx=ok;sent=true;msgs=1;final=sent$', :'s_ok');
select public.t_chk('L31 mode on, ineligible user: skipped by claim, no context, nothing delivered, message held as pending',
  :'s_inel' = 'skipped;ctx=null;sent=false;msgs=0;final=pending', :'s_inel');
select public.t_chk('L32 mode on, eligible for chat but NOT proactive: skipped by claim, no context, nothing delivered',
  :'s_chat' = 'skipped;ctx=null;sent=false;msgs=0;final=pending', :'s_chat');

delete from public.policy_settings;
select public.t_sched('fb@test') as s_missing \gset
select public.t_chk('L33 settings row MISSING: claim skips, context null, nothing delivered, held as pending',
  :'s_missing' = 'skipped;ctx=null;sent=false;msgs=0;final=pending', :'s_missing');
insert into public.policy_settings (id, enforcement_mode) values (true, 'on');
alter table public.policy_settings drop constraint policy_settings_enforcement_mode_check;
alter table public.policy_settings alter column enforcement_mode drop not null;
update public.policy_settings set enforcement_mode = null;
select public.t_sched('fb@test') as s_null \gset
select public.t_chk('L34 mode NULL: claim skips, context null, nothing delivered, held as pending',
  :'s_null' = 'skipped;ctx=null;sent=false;msgs=0;final=pending', :'s_null');
update public.policy_settings set enforcement_mode = 'maybe';
select public.t_sched('fb@test') as s_bad \gset
select public.t_chk('L35 mode INVALID: claim skips, context null, nothing delivered, held as pending',
  :'s_bad' = 'skipped;ctx=null;sent=false;msgs=0;final=pending', :'s_bad');
update public.policy_settings set enforcement_mode = 'off';
alter table public.policy_settings alter column enforcement_mode set not null;
alter table public.policy_settings add constraint policy_settings_enforcement_mode_check check (enforcement_mode in ('off', 'log', 'on'));
select public.t_chk('L36 across L30 to L35 exactly one scheduler message was delivered (the eligible control) and the settings table is restored',
  (select count(*) from public.messages where session_id in ('f1000000-0000-0000-0000-000000000001','f1000000-0000-0000-0000-000000000002','f1000000-0000-0000-0000-000000000003') and role = 'character') = 1
  and (select count(*) from public.policy_settings) = 1 and (select enforcement_mode from public.policy_settings) = 'off');
