\set ON_ERROR_STOP 0
-- ============ K. capability rules for the future teen tier (teen tier switched on only inside this test) ============
select public.t_signup('teen@test','{}','email');
select public.t_signup('adultzz@test','{}','email');
insert into public.user_age (user_id, date_of_birth, source) select id, public.t_dobyo(17,0,'UTC'), 'registration' from auth.users where email='teen@test';
insert into public.user_age (user_id, date_of_birth, source) select id, public.t_dobyo(30,0,'UTC'), 'registration' from auth.users where email='adultzz@test';
insert into public.user_jurisdiction (user_id, declared_country, declared_at) select id, 'ZZ', now() from auth.users where email in ('teen@test','adultzz@test');
insert into public.legal_acceptances (user_id, document, version) select u.id, d, '1' from auth.users u, (values ('terms'),('privacy')) v(d) where u.email in ('teen@test','adultzz@test');
update public.policy_settings set enforcement_mode='on', teen_tier_enabled=true, teen_approval_ref='TEST-TEEN-2';
update public.jurisdiction_policy set teen_available=true, launch_min_age=16 where scope_code='ZZ' and superseded_at is null;
create or replace function public.t_id(p text) returns text language sql as $$ select id::text from auth.users where email = p $$;
create or replace function public.t_dec(p_uid text) returns text language sql as $$ select (public.t_q(p_uid,'authenticated','select public.my_policy() as p')::jsonb -> 0 -> 'p' ->> 'decision') $$;
create or replace function public.t_pol(p_uid text) returns jsonb language sql as $$ select public.t_q(p_uid,'authenticated','select public.my_policy() as p')::jsonb -> 0 -> 'p' $$;
insert into public.characters (id, owner_id, name, visibility) values ('c3333333-0000-0000-0000-000000000001', (select id from auth.users where email='adultzz@test'), 'AdultZZPublic', 'public');
insert into public.sessions (id, user_id) select '53333333-0000-0000-0000-000000000001', id from auth.users where email='teen@test';
select public.t_chk('K1 teen resolves as allow_restricted with EVERY capability off by default', public.t_dec(public.t_id('teen@test')) = 'allow_restricted'
  and not (select bool_or(value::boolean) from jsonb_each_text(public.t_pol(public.t_id('teen@test')) -> 'capabilities')));
select public.t_chk('K2 teen cannot see public characters made by adults (Discover and adult public characters disabled)', public.t_q(public.t_id('teen@test'),'authenticated','select name from public.characters') = '[]');
select public.t_chk('K3 teen cannot create or publish characters',
  public.t_dml(public.t_id('teen@test'),'authenticated',format('insert into public.characters (owner_id, name, visibility) values (%L, ''t'', ''private'')', public.t_id('teen@test'))) like 'ERR:%row-level security%'
  and public.t_dml(public.t_id('teen@test'),'authenticated',format('insert into public.characters (owner_id, name, visibility) values (%L, ''t'', ''public'')', public.t_id('teen@test'))) like 'ERR:%row-level security%');
select public.t_chk('K4 teen cannot send chat messages or open chats',
  public.t_dml(public.t_id('teen@test'),'authenticated','insert into public.messages (session_id, role, content) values (''53333333-0000-0000-0000-000000000001'', ''user'', ''hi'')') like 'ERR:%row-level security%'
  and public.t_dml(public.t_id('teen@test'),'authenticated',format('insert into public.sessions (user_id) values (%L)', public.t_id('teen@test'))) like 'ERR:%row-level security%');
select public.t_chk('K5 teen cannot write memory or share memory',
  public.t_dml(public.t_id('teen@test'),'authenticated',format('insert into public.character_memories (user_id, character_id) values (%L, ''c1111111-0000-0000-0000-000000000002'')', public.t_id('teen@test'))) like 'ERR:%row-level security%'
  and public.t_dml(public.t_id('teen@test'),'authenticated',format('insert into public.memory_shares (user_id) values (%L)', public.t_id('teen@test'))) like 'ERR:%row-level security%');
select public.t_chk('K6 teen cannot use reminders and check-ins (database functions refuse)', public.t_q(public.t_id('teen@test'),'authenticated','select public.proactive_save_settings(true, null, null, null, ''UTC'', 3)') like 'ERR:%age_policy_blocked%');
select public.t_chk('K7 the scheduler never sends to a teen, but does for the adult', public.policy_allows_user((select id from auth.users where email='teen@test'), 'proactive') = false and public.policy_allows_user((select id from auth.users where email='adultzz@test'), 'proactive') = true);
select public.t_chk('K8 the adult in the same country is unaffected: sees the public character and can create',
  public.t_q(public.t_id('adultzz@test'),'authenticated','select name from public.characters where name = ''AdultZZPublic''')::jsonb = '[{"name":"AdultZZPublic"}]'::jsonb
  and public.t_dml(public.t_id('adultzz@test'),'authenticated',format('insert into public.characters (owner_id, name, visibility) values (%L, ''mine'', ''private'')', public.t_id('adultzz@test'))) = 'OK:1');
update public.jurisdiction_policy set capability_overrides = '{"teen":{"chat":true}}' where scope_code='ZZ' and superseded_at is null;
select public.t_chk('K9 enabling ONE teen capability in the country policy turns on only that one',
  public.t_dml(public.t_id('teen@test'),'authenticated','insert into public.messages (session_id, role, content) values (''53333333-0000-0000-0000-000000000001'', ''user'', ''hi'')') = 'OK:1'
  and public.t_dml(public.t_id('teen@test'),'authenticated',format('insert into public.characters (owner_id, name, visibility) values (%L, ''t'', ''private'')', public.t_id('teen@test'))) like 'ERR:%row-level security%');
select public.t_chk('K10 teen provider list is empty until terms are confirmed; adults get all providers allowed for adults',
  public.t_pol(public.t_id('teen@test')) -> 'providers' = '[]'::jsonb and jsonb_array_length(public.t_pol(public.t_id('adultzz@test')) -> 'providers') = 3);
update public.jurisdiction_policy set provider_restrictions = '{"gemini": false}' where scope_code='ZZ' and superseded_at is null;
select public.t_chk('K11 a country can switch one provider off', (public.t_pol(public.t_id('adultzz@test')) -> 'providers') @> '["groq"]'::jsonb and not ((public.t_pol(public.t_id('adultzz@test')) -> 'providers') @> '["gemini"]'::jsonb));
update public.policy_settings set provider_terms = jsonb_set(jsonb_set(provider_terms, '{groq,minors_allowed}', 'true'), '{groq,status}', '"confirmed"');
select public.t_chk('K12 a teen only gets a provider that is both marked minors_allowed and confirmed', public.t_pol(public.t_id('teen@test')) -> 'providers' = '["groq"]'::jsonb);
update public.policy_settings set enforcement_mode='off', teen_tier_enabled=false, teen_approval_ref=null, provider_terms = jsonb_set(jsonb_set(provider_terms, '{groq,minors_allowed}', 'false'), '{groq,status}', '"unconfirmed"');
select public.t_chk('K13 teen switch really is back off and the 17 year old is refused again', (public.policy_eval(public.t_dobyo(17,0,'UTC'),'ZZ',null,'declared',null) ->> 'decision') = 'blocked_age');
