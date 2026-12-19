\set ON_ERROR_STOP 0
-- state: mode on. u1 admin/adult NG. u2 minor (16). Give u2 a declared country like a completed gate would.
insert into public.user_jurisdiction (user_id, declared_country, declared_at, status) values ('22222222-2222-2222-2222-222222222222','NG', now(), 'unknown') on conflict do nothing;
create or replace function public.t_dec(p_uid text) returns text language sql as $$ select (public.t_q(p_uid,'authenticated','select public.my_policy() as p')::jsonb -> 0 -> 'p' ->> 'decision') $$;

-- ============ F. resolver as the app sees it ============
select public.t_chk('F1 my_policy for an eligible adult is allow and leaks no date of birth',
  public.t_dec('11111111-1111-1111-1111-111111111111') = 'allow'
  and public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select public.my_policy() as p') !~* '(birth|dob|1995)');
select public.t_chk('F2 my_policy for a 16 year old in an adult only country is blocked_age, every capability off',
  public.t_dec('22222222-2222-2222-2222-222222222222') = 'blocked_age'
  and not (select bool_or(value::boolean) from jsonb_each_text((public.t_q('22222222-2222-2222-2222-222222222222','authenticated','select public.my_policy() as p')::jsonb -> 0 -> 'p' -> 'capabilities'))));
select public.t_chk('F3 anonymous callers cannot read a policy', public.t_q(null,'anon','select public.my_policy()') like 'ERR:%permission denied%');

select public.policy_check_server(public.t_sec(), '11111111-1111-1111-1111-111111111111', 'NG', 'login');
select public.t_chk('F4a detected country recorded as consistent', (select detected_country||status from public.user_jurisdiction where user_id='11111111-1111-1111-1111-111111111111') = 'NGconsistent');
select public.policy_check_server(public.t_sec(), '11111111-1111-1111-1111-111111111111', 'US', 'api');
select public.t_chk('F4b temporary travel to an unreviewed country: restricted while the mismatch stands, registered residence NOT changed',
  (select declared_country||'/'||detected_country||'/'||status from public.user_jurisdiction where user_id='11111111-1111-1111-1111-111111111111') = 'NG/US/discrepancy'
  and public.t_dec('11111111-1111-1111-1111-111111111111') = 'needs_country_review');
select public.policy_check_server(public.t_sec(), '11111111-1111-1111-1111-111111111111', 'NG', 'api');
select public.t_chk('F4c back home: allowed again without any manual step', public.t_dec('11111111-1111-1111-1111-111111111111') = 'allow');
select public.t_chk('F5 mismatches and blocked decisions are logged', exists (select 1 from public.policy_decision_log where user_id='11111111-1111-1111-1111-111111111111' and decision='needs_country_review'));
select public.policy_check_server(public.t_sec(), '22222222-2222-2222-2222-222222222222', 'ZZ', 'api');
select public.t_chk('F6 IP country alone can never unlock someone (16 year old detected in an open country stays blocked)', public.t_dec('22222222-2222-2222-2222-222222222222') = 'blocked_age');
select public.t_chk('F7 unknown user and wrong secret refused',
  (select public.t_q(null,'anon',$q$select public.policy_check_server(public.t_sec(), '99999999-9999-9999-9999-999999999999', 'NG', 'api')$q$)) like 'ERR:%unknown_user%'
  and (select public.t_q(null,'anon',$q$select public.policy_check_server('wrong-wrong-wrong-wrong-wrong-0', '11111111-1111-1111-1111-111111111111', 'NG', 'api')$q$)) like 'ERR:%forbidden%');
select public.t_chk('F8 direct database access to the protected tables is refused for signed in users',
  public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select * from public.user_age') like 'ERR:%permission denied%'
  and public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select * from public.user_jurisdiction') like 'ERR:%permission denied%'
  and public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select * from public.age_audit') like 'ERR:%permission denied%'
  and public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select * from public.policy_decision_log') like 'ERR:%permission denied%'
  and public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select * from public.jurisdiction_policy') like 'ERR:%permission denied%'
  and public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select * from public.policy_settings') like 'ERR:%permission denied%'
  and public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select * from public.legal_acceptances') like 'ERR:%permission denied%');
select public.t_chk('F9 attempt to edit DOB through the database API (update, insert, delete) is refused',
  public.t_dml('22222222-2222-2222-2222-222222222222','authenticated',$q$update public.user_age set date_of_birth = '1990-01-01'$q$) like 'ERR:%permission denied%'
  and public.t_dml('22222222-2222-2222-2222-222222222222','authenticated',$q$insert into public.user_age (user_id, date_of_birth) values ('22222222-2222-2222-2222-222222222222','1990-01-01')$q$) like 'ERR:%permission denied%'
  and public.t_dml('22222222-2222-2222-2222-222222222222','authenticated',$q$delete from public.user_age$q$) like 'ERR:%permission denied%'
  and public.t_dml('22222222-2222-2222-2222-222222222222','authenticated',$q$update public.policy_settings set enforcement_mode='off'$q$) like 'ERR:%permission denied%');
select public.t_chk('F10 internal functions are not callable by users (policy_core, policy_eval, policy_pick, submit/age gate server needs the secret)',
  public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.policy_core('11111111-1111-1111-1111-111111111111', null, null)$q$) like 'ERR:%permission denied%'
  and public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.policy_eval(date '1990-01-01','NG',null,'declared',null)$q$) like 'ERR:%permission denied%'
  and public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.submit_age_gate_server('x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x', '22222222-2222-2222-2222-222222222222', date '1990-01-01','NG','1','1',null)$q$) like 'ERR:%forbidden%');
update auth.users set raw_user_meta_data = raw_user_meta_data || '{"date_of_birth":"1980-01-01"}' where id='22222222-2222-2222-2222-222222222222';
select public.t_chk('F11 changing the DOB in account metadata (what a user can do from the browser) does not change eligibility', public.t_dec('22222222-2222-2222-2222-222222222222') = 'blocked_age');

-- ============ G. database rules (RLS) with enforcement on ============
select public.t_chk('G1 eligible adult still sees own and public characters', (select public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select name from public.characters order by name'))::jsonb = '[{"name":"AdultOwn"},{"name":"AdultPublic"}]'::jsonb);
select public.t_chk('G2 blocked 16 year old sees NO characters, not even public ones', (select public.t_q('22222222-2222-2222-2222-222222222222','authenticated','select name from public.characters')) = '[]');
select public.t_chk('G3 blocked user cannot create a character', public.t_dml('22222222-2222-2222-2222-222222222222','authenticated',$q$insert into public.characters (owner_id, name) values ('22222222-2222-2222-2222-222222222222','x')$q$) like 'ERR:%row-level security%');
select public.t_chk('G4 logged out visitors cannot read public characters while enforcement is on', (select public.t_q(null,'anon','select name from public.characters')) = '[]');
insert into public.sessions (id, user_id) values ('52222222-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222');
insert into public.messages (session_id, role, content) values ('52222222-0000-0000-0000-000000000001','user','hi');
select public.t_chk('G5 blocked user cannot read their own sessions or messages', public.t_q('22222222-2222-2222-2222-222222222222','authenticated','select id from public.sessions') = '[]' and public.t_q('22222222-2222-2222-2222-222222222222','authenticated','select id from public.messages') = '[]');
select public.t_chk('G6 the restrictive rule only removes access: u1 never sees u2 data', (select public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select id from public.sessions')) = '[{"id":"51111111-0000-0000-0000-000000000001"}]');
select public.t_chk('G7 blocked user cannot write memory, feedback, memory settings, drafts',
  public.t_dml('22222222-2222-2222-2222-222222222222','authenticated',$q$insert into public.feedback (user_id) values ('22222222-2222-2222-2222-222222222222')$q$) like 'ERR:%row-level security%'
  and public.t_dml('22222222-2222-2222-2222-222222222222','authenticated',$q$insert into public.memory_settings (user_id) values ('22222222-2222-2222-2222-222222222222')$q$) like 'ERR:%row-level security%'
  and public.t_dml('22222222-2222-2222-2222-222222222222','authenticated',$q$insert into public.character_drafts (owner_id) values ('22222222-2222-2222-2222-222222222222')$q$) like 'ERR:%row-level security%'
  and public.t_dml('22222222-2222-2222-2222-222222222222','authenticated',$q$insert into public.character_memories (user_id, character_id) values ('22222222-2222-2222-2222-222222222222','c1111111-0000-0000-0000-000000000002')$q$) like 'ERR:%row-level security%');
select public.t_chk('G8 eligible adult can still write feedback and settings', public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$insert into public.feedback (user_id) values ('11111111-1111-1111-1111-111111111111')$q$) = 'OK:1');
select public.t_chk('G9 user facing database functions refuse a blocked user (they would otherwise skip RLS)',
  public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.proactive_save_settings(true, null, null, null, 'UTC', 3)$q$) like 'ERR:%age_policy_blocked%'
  and public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.proactive_cancel('00000000-0000-0000-0000-000000000000')$q$) like 'ERR:%age_policy_blocked%'
  and public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.proactive_decline('00000000-0000-0000-0000-000000000000')$q$) like 'ERR:%age_policy_blocked%'
  and public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.proactive_set_character('c1111111-0000-0000-0000-000000000001', true)$q$) like 'ERR:%age_policy_blocked%'
  and public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.submit_report('52222222-0000-0000-0000-000000000001','x','y',null)$q$) like 'ERR:%age_policy_blocked%'
  and public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.record_probe_attempt('x','y','52222222-0000-0000-0000-000000000001')$q$) like 'ERR:%age_policy_blocked%'
  and public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.synthia_escalate('52222222-0000-0000-0000-000000000001','a','b','c','d',null)$q$) like 'ERR:%age_policy_blocked%'
  and public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.proactive_confirm('00000000-0000-0000-0000-000000000000','a',null,'UTC')$q$) like 'ERR:%age_policy_blocked%'
  and public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.proactive_propose('52222222-0000-0000-0000-000000000001','reminder','t',null,null,'UTC')$q$) like 'ERR:%age_policy_blocked%');
select public.t_chk('G10 the same functions do NOT say age_policy_blocked for an eligible adult',
  public.t_q('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.proactive_cancel('00000000-0000-0000-0000-000000000000')$q$) not like '%age_policy_blocked%'
  and public.t_q('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.proactive_decline('00000000-0000-0000-0000-000000000000')$q$) not like '%age_policy_blocked%');
insert into public.scheduled_messages (id, user_id, session_id, status, due_at, sent_at) values ('a2222222-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222222','52222222-0000-0000-0000-000000000001','sent', now(), now());
select public.t_dml('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.proactive_mark_seen('52222222-0000-0000-0000-000000000001')$q$);
select public.t_chk('G11 mark_seen does nothing for a blocked user', (select seen_at from public.scheduled_messages where id='a2222222-0000-0000-0000-000000000001') is null);

-- ============ I. scheduled messages ============
insert into public.scheduled_messages (id, user_id, character_id, session_id, kind, status, due_at) values
 ('a1111111-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','c1111111-0000-0000-0000-000000000001','51111111-0000-0000-0000-000000000001','reminder','pending', now() - interval '1 minute'),
 ('a2222222-0000-0000-0000-000000000002','22222222-2222-2222-2222-222222222222','c1111111-0000-0000-0000-000000000001','52222222-0000-0000-0000-000000000001','reminder','pending', now() - interval '1 minute');
select public.scheduler_claim(public.t_sec(), null, 10);
select public.t_chk('I1 scheduler claims the eligible user and SKIPS the blocked one (message stays pending, not deleted)',
  (select status from public.scheduled_messages where id='a1111111-0000-0000-0000-000000000001') = 'processing'
  and (select status from public.scheduled_messages where id='a2222222-0000-0000-0000-000000000002') = 'pending');
update public.scheduled_messages set status='processing' where id='a2222222-0000-0000-0000-000000000002';
select public.t_chk('I2 scheduler_context for a blocked user returns nothing, for an eligible user minor flag is false (from the protected table)',
  public.scheduler_context(public.t_sec(), 'a2222222-0000-0000-0000-000000000002') is null
  and (public.scheduler_context(public.t_sec(), 'a1111111-0000-0000-0000-000000000001') -> 'user' ->> 'is_minor') = 'false');
select public.scheduler_deliver(public.t_sec(), 'a2222222-0000-0000-0000-000000000002', 'hello');
select public.t_chk('I3 scheduler_deliver refuses a blocked user and puts the message back to pending, no message written',
  (select status from public.scheduled_messages where id='a2222222-0000-0000-0000-000000000002') = 'pending'
  and (select count(*) from public.messages where session_id='52222222-0000-0000-0000-000000000001' and role='character') = 0);
select public.t_chk('I4 user_is_minor reads the protected table', public.user_is_minor('22222222-2222-2222-2222-222222222222') and not public.user_is_minor('11111111-1111-1111-1111-111111111111'));

-- ============ H. appeals and corrections ============
create or replace function public.t_req(p_user uuid, p_pending boolean default true) returns uuid language sql security definer set search_path = public as $$
  select id from public.eligibility_requests where user_id = p_user and (not p_pending or status = 'pending') order by created_at desc limit 1 $$;
select public.t_chk('H1 a 16 year old asks for a DOB correction', public.t_dml('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.submit_eligibility_request('dob_correction', date '1990-06-01', null, 'typed the wrong year')$q$) = 'OK:1');
select public.t_chk('H2 while the request is pending the person is under_review and still has NO access (appeals never grant access)',
  public.t_dec('22222222-2222-2222-2222-222222222222') = 'under_review' and (select public.t_q('22222222-2222-2222-2222-222222222222','authenticated','select name from public.characters')) = '[]'
  and (select date_of_birth from public.user_age where user_id='22222222-2222-2222-2222-222222222222') = date '2010-01-01');
select public.t_chk('H3 duplicate pending request is not created twice', (select (public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.submit_eligibility_request('dob_correction', date '1990-06-01', null, 'again') as r$q$)::jsonb -> 0 -> 'r' ->> 'created')) = 'false');
select public.t_chk('H4 a normal user cannot approve their own request', public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.admin_decide_eligibility_request(public.t_req('22222222-2222-2222-2222-222222222222'),'approved','self')$q$) like 'ERR:%forbidden%');
select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_decide_eligibility_request(public.t_req('22222222-2222-2222-2222-222222222222'),'approved','id seen by admin')$q$);
select public.t_chk('H5 approved correction updates the protected DOB, marks source correction, logs before and after with the admin',
  (select date_of_birth from public.user_age where user_id='22222222-2222-2222-2222-222222222222') = date '1990-06-01'
  and (select source from public.user_age where user_id='22222222-2222-2222-2222-222222222222') = 'correction'
  and exists (select 1 from public.age_audit where user_id='22222222-2222-2222-2222-222222222222' and event='dob_correction_approved' and dob_before = date '2010-01-01' and dob_after = date '1990-06-01' and actor like 'admin:%' and reason='id seen by admin'));
select public.t_chk('H6 eligibility is recalculated after the correction (now an adult in NG: allow) and the decision is recorded on the request',
  public.t_dec('22222222-2222-2222-2222-222222222222') = 'allow' and (select policy_version_at_decision from public.eligibility_requests where user_id='22222222-2222-2222-2222-222222222222') = 4);
select public.t_chk('H6b a legacy account is not forced to accept the terms just because its DOB was corrected', (select legacy from public.user_age where user_id='22222222-2222-2222-2222-222222222222'));
select public.t_chk('H7 residence change request by u3, then admin rejects: nothing changes', public.t_dml('33333333-3333-3333-3333-333333333333','authenticated',$q$select public.submit_eligibility_request('residence_change', null, 'ZZ', 'moved')$q$) = 'OK:1');
select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_decide_eligibility_request(public.t_req('33333333-3333-3333-3333-333333333333'),'rejected','no proof')$q$);
select public.t_chk('H8 rejected request: country unchanged, status rejected, audit has no DOB', (select declared_country from public.user_jurisdiction where user_id='33333333-3333-3333-3333-333333333333') = 'NG'
  and (select status from public.eligibility_requests where user_id='33333333-3333-3333-3333-333333333333') = 'rejected'
  and exists (select 1 from public.age_audit where user_id='33333333-3333-3333-3333-333333333333' and event='residence_change_rejected' and dob_before is null and dob_after is null));
select public.t_dml('33333333-3333-3333-3333-333333333333','authenticated',$q$select public.submit_eligibility_request('residence_change', null, 'ZZ', 'moved for work, contract attached')$q$);
select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_decide_eligibility_request(public.t_req('33333333-3333-3333-3333-333333333333'),'approved','verified')$q$);
select public.t_chk('H9 approved residence change updates the country, keeps history, and is re-evaluated under the NEW country policy',
  (select declared_country from public.user_jurisdiction where user_id='33333333-3333-3333-3333-333333333333') = 'ZZ'
  and (select count(*) from public.residence_history where user_id='33333333-3333-3333-3333-333333333333') = 2
  and public.t_dec('33333333-3333-3333-3333-333333333333') = 'allow');
select public.t_chk('H10 bad request kinds and missing reasons are refused',
  public.t_q('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.submit_eligibility_request('hack', null, null, 'x')$q$) like 'ERR:%bad_kind%'
  and public.t_q('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.submit_eligibility_request('eligibility_review', null, null, '  ')$q$) like 'ERR:%reason_required%'
  and public.t_q('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.submit_eligibility_request('residence_change', null, 'nigeria', 'x')$q$) like 'ERR:%bad_country%');
select public.t_chk('H11 a signed out caller cannot raise a request', public.t_q(null,'anon',$q$select public.submit_eligibility_request('eligibility_review', null, null, 'x')$q$) like 'ERR:%permission denied%');

-- ============ J. fail closed, withdrawal, switches ============
update public.jurisdiction_policy set superseded_at = now() where scope_code='NG' and superseded_at is null;
select public.t_chk('J1 country approval withdrawn (no current policy): existing users are restricted, not silently allowed', public.t_dec('11111111-1111-1111-1111-111111111111') = 'blocked_region' and (select public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select name from public.characters')) = '[]');
update public.jurisdiction_policy set superseded_at = null where scope_code='NG' and version = 4;
select public.t_chk('J2 policy restored: access returns', public.t_dec('11111111-1111-1111-1111-111111111111') = 'allow');
create table public.t_bak as select * from public.jurisdiction_policy;
delete from public.jurisdiction_policy;
select public.t_chk('J3 no policy rows at all: fails closed (blocked_region/no_policy), never permissive', public.t_dec('11111111-1111-1111-1111-111111111111') = 'blocked_region' and (select public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select name from public.characters')) = '[]');
insert into public.jurisdiction_policy select * from public.t_bak;
alter function public.policy_core(uuid, text, date) rename to policy_core_broken;
select public.t_chk('J4 resolver itself broken (function missing): RLS fails closed', (select public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select name from public.characters')) = '[]'
  and public.t_q('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.proactive_cancel('00000000-0000-0000-0000-000000000000')$q$) like 'ERR:%age_policy_blocked%');
alter function public.policy_core_broken(uuid, text, date) rename to policy_core;
select public.t_chk('J5 resolver restored: access returns', (select public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select name from public.characters order by name'))::jsonb = '[{"name":"AdultOwn"},{"name":"AdultPublic"}]'::jsonb);
select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_set_enforcement_mode('log')$q$);
update public.jurisdiction_policy set superseded_at = now() where scope_code='NG' and superseded_at is null;
select public.t_chk('J6 mode log: even with approval withdrawn nothing is blocked at the database (decisions only logged)', (select public.t_q('11111111-1111-1111-1111-111111111111','authenticated','select name from public.characters order by name'))::jsonb = '[{"name":"AdultOwn"},{"name":"AdultPublic"}]'::jsonb);
update public.jurisdiction_policy set superseded_at = null where scope_code='NG' and version = 4;
select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_set_enforcement_mode('off')$q$);
select public.t_chk('J7 only platform admins can change the mode', public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.admin_set_enforcement_mode('on')$q$) like 'ERR:%forbidden%' and (select enforcement_mode from public.policy_settings) = 'off');
select public.t_chk('J8 mode change is audited', exists (select 1 from public.age_audit where event='enforcement_mode_changed' and reason='off'));
