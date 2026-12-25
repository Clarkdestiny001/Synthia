-- ============ M. scheduler_context returns the owner of the message (migration 20261224120000) ============
-- Runs after suites A to L in the same disposable database. Everything here is invented fixture data.
-- Countries ZX (open, adult), ZW (open, Groq switched off), ZV (open, Groq and Gemini both switched off).

insert into public.jurisdiction_policy (scope_type, scope_code, status, approval_state, legal_approval_ref, launch_min_age, calendar_tz, note, capability_overrides, provider_restrictions)
values ('country', 'ZW', 'open', 'approved', 'TEST-FIXTURE-ZW', 18, 'UTC', 'fixture', '{}'::jsonb, '{"groq": false}'::jsonb),
       ('country', 'ZV', 'open', 'approved', 'TEST-FIXTURE-ZV', 18, 'UTC', 'fixture', '{}'::jsonb, '{"groq": false, "gemini": false}'::jsonb);
select public.t_signup('ga@test', '{}', 'email');   -- adult in ZX, eligible for everything
select public.t_signup('gb@test', '{}', 'email');   -- a second adult in ZX
select public.t_signup('gc@test', '{}', 'email');   -- adult in ZW, Groq switched off for the country
select public.t_signup('gd@test', '{}', 'email');   -- adult in ZV, both language model providers switched off
select public.t_signup('ge@test', '{}', 'email');   -- 15 years old
insert into public.user_age (user_id, date_of_birth, source) select id, public.t_dobyo(30,0,'UTC'), 'registration' from auth.users where email in ('ga@test','gb@test','gc@test','gd@test');
insert into public.user_age (user_id, date_of_birth, source) select id, public.t_dobyo(15,0,'UTC'), 'registration' from auth.users where email = 'ge@test';
insert into public.user_jurisdiction (user_id, declared_country, declared_at)
  select id, case email when 'gc@test' then 'ZW' when 'gd@test' then 'ZV' else 'ZX' end, now() from auth.users where email in ('ga@test','gb@test','gc@test','gd@test','ge@test');
insert into public.legal_acceptances (user_id, document, version) select u.id, d, '1' from auth.users u, (values ('terms'),('privacy')) v(d) where u.email in ('ga@test','gb@test','gc@test','gd@test','ge@test');
insert into public.sessions (id, user_id)
  select ('a1000000-0000-0000-0000-00000000000' || n)::uuid, id from auth.users, (values (1, 'ga@test'), (2, 'gb@test'), (3, 'gc@test'), (4, 'gd@test'), (5, 'ge@test')) v(n, e) where email = e;
-- Each fixture person owns one private character, and their session is a conversation with it.
insert into public.characters (id, owner_id, name, visibility)
  select ('c9000000-0000-0000-0000-00000000000' || n)::uuid, id, 'Own' || n, 'private' from auth.users, (values (1, 'ga@test'), (2, 'gb@test'), (3, 'gc@test'), (4, 'gd@test'), (5, 'ge@test')) v(n, e) where email = e;
update public.sessions set character_id = ('c9000000-0000-0000-0000-00000000000' || right(id::text, 1))::uuid where id::text like 'a1000000-%';
insert into public.messages (session_id, role, content) values
  ('a1000000-0000-0000-0000-000000000001', 'user', 'message of ga'),
  ('a1000000-0000-0000-0000-000000000002', 'user', 'message of gb');

-- A scheduled message that a worker has already claimed ("processing"), owned by the given account (or by nobody).
create or replace function public.t_sm(p_email text, p_nobody boolean default false, p_status text default 'processing') returns uuid language plpgsql as $$
declare mid uuid := gen_random_uuid(); u uuid := public.t_fid(p_email)::uuid; sess uuid; chr uuid;
begin
  select id, character_id into sess, chr from public.sessions where user_id = u and id::text like 'a1000000-%' order by id limit 1;
  insert into public.scheduled_messages (id, user_id, character_id, session_id, kind, status, due_at, locked_until, attempts)
  values (mid, case when p_nobody then null else u end, chr, sess, 'reminder', p_status, now() - interval '1 minute', now() + interval '2 minutes', 1);
  return mid;
end $$;
create or replace function public.t_ctx(p_mid uuid) returns jsonb language sql as $$ select public.scheduler_context(public.t_sec(), p_mid) $$;

-- ---- the owner is returned, correctly, per item ----
update public.policy_settings set enforcement_mode = 'on';
select public.t_sm('ga@test') as m_ga \gset
select public.t_sm('gb@test') as m_gb \gset
select public.t_sm('ga@test') as m_ga2 \gset
select public.t_ctx(:'m_ga'::uuid)::text as c_ga \gset
select public.t_ctx(:'m_gb'::uuid)::text as c_gb \gset
select public.t_ctx(:'m_ga2'::uuid)::text as c_ga2 \gset
select public.t_chk('M01 mode on: the context of an eligible person names that person as the owner',
  (:'c_ga'::jsonb ->> 'user_id') = public.t_fid('ga@test'), :'c_ga');
select public.t_chk('M02 two different people: each item returns its own owner and never the other one',
  (:'c_ga'::jsonb ->> 'user_id') = public.t_fid('ga@test') and (:'c_gb'::jsonb ->> 'user_id') = public.t_fid('gb@test')
  and (:'c_ga'::jsonb ->> 'user_id') <> (:'c_gb'::jsonb ->> 'user_id')
  and (:'c_ga2'::jsonb ->> 'user_id') = public.t_fid('ga@test'));
select public.t_chk('M03 the owner is a JSON string that is a valid uuid and matches the account',
  jsonb_typeof(:'c_ga'::jsonb -> 'user_id') = 'string' and (:'c_ga'::jsonb ->> 'user_id')::uuid = public.t_fid('ga@test')::uuid);
select public.t_chk('M04 the returned keys are exactly the old keys plus user_id',
  (select array_agg(k order by k) from jsonb_object_keys(:'c_ga'::jsonb) k)
  = array['character','due_at','event_at','event_title','id','kind','messages','timezone','user','user_id']::text[],
  (select string_agg(k, ',' order by k) from jsonb_object_keys(:'c_ga'::jsonb) k));
select public.t_chk('M05 existing values are unchanged: id, kind, timezone, character fields, user fields',
  (:'c_ga'::jsonb ->> 'id') = :'m_ga' and (:'c_ga'::jsonb ->> 'kind') = 'reminder' and (:'c_ga'::jsonb ->> 'timezone') = 'UTC'
  and (select array_agg(k order by k) from jsonb_object_keys(:'c_ga'::jsonb -> 'character') k)
      = array['backstory','behavioral_rules','is_system','name','speaking_style','temperament','traits']::text[]
  and (:'c_ga'::jsonb -> 'character' ->> 'is_system') = 'false'
  and (select array_agg(k order by k) from jsonb_object_keys(:'c_ga'::jsonb -> 'user') k) = array['gender','is_minor','name']::text[]
  and (:'c_ga'::jsonb -> 'user' ->> 'is_minor') = 'false',
  :'c_ga');
select public.t_chk('M06 the messages are still only the owner''s own conversation',
  jsonb_array_length(:'c_ga'::jsonb -> 'messages') = 1 and (:'c_ga'::jsonb -> 'messages' -> 0 ->> 'content') = 'message of ga'
  and jsonb_array_length(:'c_gb'::jsonb -> 'messages') = 1 and (:'c_gb'::jsonb -> 'messages' -> 0 ->> 'content') = 'message of gb');
select public.t_chk('M07 the owner returned by the context is eligible for check-ins under the same policy the claim step uses',
  public.policy_allows_user((:'c_ga'::jsonb ->> 'user_id')::uuid, 'proactive') and public.policy_allows_user((:'c_gb'::jsonb ->> 'user_id')::uuid, 'proactive'));

-- ---- ineligible people never get a context, so their id never leaves the database ----
select public.t_sm('ge@test') as m_ge \gset
select public.t_sm('fc@test') as m_fc \gset
select public.t_chk('M08 mode on, under-age owner: no context at all', public.t_ctx(:'m_ge'::uuid) is null);
select public.t_chk('M09 mode on, owner without the proactive capability (ZY): no context at all', public.t_ctx(:'m_fc'::uuid) is null);
select public.t_chk('M10 mode on, the claim step also skips both of them (same decision)',
  not public.policy_allows_user(public.t_fid('ge@test')::uuid, 'proactive') and not public.policy_allows_user(public.t_fid('fc@test')::uuid, 'proactive'));

-- ---- a message with no owner ----
select public.t_sm('ga@test', true) as m_none \gset
select public.t_chk('M11 mode on, message with NO owner: no context', public.t_ctx(:'m_none'::uuid) is null);
update public.policy_settings set enforcement_mode = 'off';
select public.t_chk('M12 mode off (the shipped setting), message with NO owner: still no context (the guard, not the policy, stops it)',
  public.t_ctx(:'m_none'::uuid) is null);
select public.t_ctx(:'m_ga'::uuid)::text as c_ga_off \gset
select public.t_chk('M13 mode off, eligible owner: the context still works and names the owner (behaviour for the shipped setting is unchanged)',
  (:'c_ga_off'::jsonb ->> 'user_id') = public.t_fid('ga@test') and (:'c_ga_off'::jsonb ->> 'kind') = 'reminder');

-- ---- unchanged guards ----
select public.t_chk('M14 a wrong secret is still refused with an error',
  (select public.t_q(null, 'anon', $q$select public.scheduler_context('wrong-secret', gen_random_uuid())$q$)) like 'ERR:%forbidden%');
select public.t_chk('M15 an unknown id, and a message that is not in "processing", still return nothing',
  public.t_ctx(gen_random_uuid()) is null and public.t_ctx(public.t_sm('ga@test', false, 'pending')) is null and public.t_ctx(public.t_sm('ga@test', false, 'sent')) is null);
select public.t_chk('M16 attributes equal the pinned PRODUCTION definition of 2026-12-24: security definer, owner postgres, search_path, privileges (postgres, anon, authenticated, service_role execute), volatile, not strict, returns jsonb',
  (select p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres'
      and p.proconfig = array['search_path=public, extensions, pg_temp']::text[]
      and p.proacl::text = '{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}'
      and p.provolatile = 'v' and not p.proisstrict and not p.proleakproof and p.proparallel = 'u'
      and pg_get_function_result(p.oid) = 'jsonb' and pg_get_function_identity_arguments(p.oid) = 'p_secret text, p_id uuid'
     from pg_proc p where p.oid = 'public.scheduler_context(text,uuid)'::regprocedure),
  (select concat_ws(' | ', p.prosecdef::text, pg_get_userbyid(p.proowner), p.proconfig::text, p.proacl::text) from pg_proc p where p.oid = 'public.scheduler_context(text,uuid)'::regprocedure));
select public.t_chk('M17 there is exactly one scheduler_context function (the replacement did not add an overload)',
  (select count(*) from pg_proc where proname = 'scheduler_context' and pronamespace = 'public'::regnamespace) = 1);

-- ---- the owner id leads to the right provider decision (what api/run-schedules.ts does with it) ----
update public.policy_settings set enforcement_mode = 'on';
select public.t_sm('gc@test') as m_gc \gset
select public.t_sm('gd@test') as m_gd \gset
select public.t_ctx(:'m_gc'::uuid)::text as c_gc \gset
select public.t_ctx(:'m_gd'::uuid)::text as c_gd \gset
create or replace function public.t_prov(p_ctx text) returns jsonb language sql as $$
  select case when (p_ctx::jsonb ->> 'user_id') is null then null
    else public.policy_check_server(public.t_sec(), (p_ctx::jsonb ->> 'user_id')::uuid, null, 'proactive') end $$;
select public.t_chk('M18 permitted person: allowed, enforced, and both language model providers are listed',
  (public.t_prov(:'c_ga') ->> 'allowed') = 'true' and (public.t_prov(:'c_ga') ->> 'enforced') = 'true'
  and (public.t_prov(:'c_ga') -> 'providers') @> '["groq","gemini"]'::jsonb, public.t_prov(:'c_ga')::text);
select public.t_chk('M19 restricted provider (ZW): the owner is allowed, Groq is NOT listed, Gemini is',
  (public.t_prov(:'c_gc') ->> 'allowed') = 'true' and not (public.t_prov(:'c_gc') -> 'providers') @> '["groq"]'::jsonb
  and (public.t_prov(:'c_gc') -> 'providers') @> '["gemini"]'::jsonb, public.t_prov(:'c_gc')::text);
select public.t_chk('M20 both providers restricted (ZV): the owner is allowed but neither Groq nor Gemini is listed',
  (public.t_prov(:'c_gd') ->> 'allowed') = 'true' and not (public.t_prov(:'c_gd') -> 'providers') @> '["groq"]'::jsonb
  and not (public.t_prov(:'c_gd') -> 'providers') @> '["gemini"]'::jsonb, public.t_prov(:'c_gd')::text);
create or replace function public.t_pol(p_user uuid, p_country text) returns jsonb language sql as $$
  select public.policy_check_server(public.t_sec(), p_user, p_country, 'proactive') $$;
create or replace function public.t_same(a jsonb, b jsonb) returns boolean language sql as $$
  select (a ->> 'allowed') is not distinct from (b ->> 'allowed') and (a ->> 'decision') is not distinct from (b ->> 'decision')
     and (a ->> 'enforced') is not distinct from (b ->> 'enforced') and (a -> 'capabilities') is not distinct from (b -> 'capabilities')
     and (a -> 'providers') is not distinct from (b -> 'providers') $$;
select public.t_chk('M21a the stored country of each owner is what the timer path uses: the stored countries differ (ZX, ZW, ZV)',
  (select string_agg(declared_country, ',' order by declared_country) from public.user_jurisdiction
    where user_id in (public.t_fid('ga@test')::uuid, public.t_fid('gc@test')::uuid, public.t_fid('gd@test')::uuid)) = 'ZV,ZW,ZX');
select public.t_chk('M21b timer path (no country) equals the user path with the owner''s STORED country: identical allowed, decision, enforced, capabilities and providers for ga (ZX), gc (ZW), gd (ZV)',
  public.t_same(public.t_prov(:'c_ga'), public.t_pol(public.t_fid('ga@test')::uuid, 'ZX'))
  and public.t_same(public.t_prov(:'c_gc'), public.t_pol(public.t_fid('gc@test')::uuid, 'ZW'))
  and public.t_same(public.t_prov(:'c_gd'), public.t_pol(public.t_fid('gd@test')::uuid, 'ZV')),
  public.t_prov(:'c_gc')::text);
select public.t_chk('M21c the owner''s STORED country decides, whatever a request claims: asking with a conflicting country (ZX) gives gc and gd exactly the timer-path answer, with the stored country reported as declared',
  public.t_same(public.t_prov(:'c_gc'), public.t_pol(public.t_fid('gc@test')::uuid, 'ZX'))
  and public.t_same(public.t_prov(:'c_gd'), public.t_pol(public.t_fid('gd@test')::uuid, 'ZX'))
  and (public.t_pol(public.t_fid('gc@test')::uuid, 'ZX') -> 'country' ->> 'declared') = 'ZW'
  and (public.t_prov(:'c_gc') -> 'country' ->> 'declared') = 'ZW'
  and (public.t_prov(:'c_gc') ->> 'policy_scope') = 'country:ZW' and (public.t_prov(:'c_gd') ->> 'policy_scope') = 'country:ZV',
  public.t_prov(:'c_gc')::text);
select public.t_chk('M21d the decision follows the message owner, not whoever else exists: two owners in different countries get different provider answers from their own contexts',
  public.t_prov(:'c_gc') -> 'providers' is distinct from public.t_prov(:'c_ga') -> 'providers'
  and public.t_prov(:'c_gd') -> 'providers' is distinct from public.t_prov(:'c_gc') -> 'providers');
select public.t_chk('M22 an under-age owner is never allowed and has no provider (and gets no context in the first place)',
  (public.policy_check_server(public.t_sec(), public.t_fid('ge@test')::uuid, null, 'proactive') ->> 'allowed') = 'false'
  and jsonb_array_length(public.policy_check_server(public.t_sec(), public.t_fid('ge@test')::uuid, null, 'proactive') -> 'providers') = 0);

-- ---- missing policy information: fail closed ----
delete from public.policy_settings;
select public.t_sm('ga@test') as m_ga3 \gset
select public.t_chk('M23 policy settings row MISSING: no context is handed out for an eligible person', public.t_ctx(:'m_ga3'::uuid) is null);
insert into public.policy_settings (id, enforcement_mode) values (true, 'off');
select public.t_chk('M24 the settings table is restored (one row, mode off) and the context works again',
  (select count(*) from public.policy_settings) = 1 and (select enforcement_mode from public.policy_settings) = 'off'
  and (public.t_ctx(:'m_ga3'::uuid) ->> 'user_id') = public.t_fid('ga@test'));

-- ---- ownership of the session and the character (defence in depth, fail closed) ----
-- Rows like these cannot be created through the app's own functions; they are written directly to prove the guard.
update public.policy_settings set enforcement_mode = 'on';
insert into public.sessions (id, user_id, character_id) values
  ('a2000000-0000-0000-0000-000000000001', public.t_fid('ga@test')::uuid, 'c9000000-0000-0000-0000-000000000002'),   -- ga talks to gb's PRIVATE character
  ('a2000000-0000-0000-0000-000000000002', public.t_fid('ga@test')::uuid, 'c1111111-0000-0000-0000-000000000002');   -- ga talks to someone's PUBLIC character
insert into public.messages (session_id, role, content) values ('a2000000-0000-0000-0000-000000000002', 'user', 'public chat of ga');
create or replace function public.t_smx(p_owner text, p_session uuid, p_char uuid) returns uuid language plpgsql as $$
declare mid uuid := gen_random_uuid();
begin
  insert into public.scheduled_messages (id, user_id, character_id, session_id, kind, status, due_at, locked_until, attempts)
  values (mid, public.t_fid(p_owner)::uuid, p_char, p_session, 'reminder', 'processing', now() - interval '1 minute', now() + interval '2 minutes', 1);
  return mid;
end $$;
select public.t_smx('ga@test', 'a1000000-0000-0000-0000-000000000002', 'c9000000-0000-0000-0000-000000000002') as m_o1 \gset
select public.t_smx('ga@test', 'a1000000-0000-0000-0000-000000000002', 'c9000000-0000-0000-0000-000000000001') as m_o2 \gset
select public.t_smx('ga@test', 'a1000000-0000-0000-0000-000000000001', 'c1111111-0000-0000-0000-000000000002') as m_o3 \gset
select public.t_smx('ga@test', 'a2000000-0000-0000-0000-000000000001', 'c9000000-0000-0000-0000-000000000002') as m_o4 \gset
select public.t_smx('ga@test', 'a2000000-0000-0000-0000-000000000002', 'c1111111-0000-0000-0000-000000000002') as m_o5 \gset
select public.t_smx('ga@test', null, 'c9000000-0000-0000-0000-000000000001') as m_o6 \gset
select public.t_chk('M25 the session belongs to ANOTHER person: no context, and none of that session''s messages leave the database',
  public.t_ctx(:'m_o1'::uuid) is null and public.t_ctx(:'m_o2'::uuid) is null);
select public.t_chk('M26 the session is the owner''s but is a conversation with a different character than the message names: no context',
  public.t_ctx(:'m_o3'::uuid) is null);
select public.t_chk('M27 the character is another person''s PRIVATE character, even with a consistent session: no context',
  public.t_ctx(:'m_o4'::uuid) is null);
select public.t_chk('M28 a PUBLIC character of someone else is still allowed (existing behaviour kept): context returned, owner named, own history only',
  (public.t_ctx(:'m_o5'::uuid) ->> 'user_id') = public.t_fid('ga@test')
  and (public.t_ctx(:'m_o5'::uuid) -> 'character' ->> 'name') = 'AdultPublic'
  and jsonb_array_length(public.t_ctx(:'m_o5'::uuid) -> 'messages') = 1
  and (public.t_ctx(:'m_o5'::uuid) -> 'messages' -> 0 ->> 'content') = 'public chat of ga');
select public.t_chk('M29 a message with no session: no context', public.t_ctx(:'m_o6'::uuid) is null);
update public.policy_settings set enforcement_mode = 'off';
select public.t_chk('M30 the same refusals hold with the shipped setting (mode off): the guards are not part of the policy switch',
  public.t_ctx(:'m_o1'::uuid) is null and public.t_ctx(:'m_o3'::uuid) is null and public.t_ctx(:'m_o4'::uuid) is null and public.t_ctx(:'m_o6'::uuid) is null
  and (public.t_ctx(:'m_o5'::uuid) ->> 'user_id') = public.t_fid('ga@test'));
select public.t_chk('M31 the ordinary rows of every fixture person still work after all of the above (nothing else was loosened or tightened)',
  (public.t_ctx(public.t_sm('ga@test')) ->> 'user_id') = public.t_fid('ga@test')
  and (public.t_ctx(public.t_sm('gb@test')) ->> 'user_id') = public.t_fid('gb@test')
  and (public.t_ctx(public.t_sm('gc@test')) ->> 'user_id') = public.t_fid('gc@test'));
