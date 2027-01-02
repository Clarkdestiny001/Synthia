-- Character hard delete block: database tests.
--
-- Run this AFTER 20270102100000_character_hard_delete_block.sql (and the earlier character removal migration).
-- It builds its own fixtures inside a transaction, tries every way to delete a character, and ends by raising an
-- error whose message is the result, so NOTHING it does is kept. It never deletes real rows.
--
-- It needs three real accounts: one creator (not an admin), one other person (not an admin) and one admin.
-- A passing run ends with:  RESULT 22/22 passed

do $test$
declare
  a uuid := '69ca3818-cc3a-4af6-993c-ab1b3860126a';      -- creator, not an admin
  b uuid := '631c78af-7557-45fb-98a4-537593a22b48';      -- someone else, not an admin
  adm uuid := '0bfa53df-8f1c-4d7d-a873-264aacd072c7';    -- admin
  c_chat uuid := gen_random_uuid();     -- has a chat, a reminder, a summary
  c_mem uuid := gen_random_uuid();      -- no chats, has a memory
  c_pro uuid := gen_random_uuid();      -- no chats, has a proactive setting
  c_share uuid := gen_random_uuid();    -- no chats, receives a shared memory
  c_rep uuid := gen_random_uuid();      -- no chats, has a memory, a report, an escalation, an investigation
  c_b uuid := gen_random_uuid();        -- belongs to the other person, has a memory
  c_retire uuid := gen_random_uuid();   -- plain, for the normal retire check
  c_noowner uuid := gen_random_uuid();  -- no owner at all
  u uuid := gen_random_uuid();          -- throwaway account for the account deletion check
  c_u1 uuid := gen_random_uuid(); c_u2 uuid := gen_random_uuid(); c_u3 uuid := gen_random_uuid();
  s_chat uuid := gen_random_uuid(); s_u uuid := gen_random_uuid(); s_ub uuid := gen_random_uuid();
  mem_a uuid := gen_random_uuid(); mem_rep uuid := gen_random_uuid(); mem_b uuid := gen_random_uuid(); mem_u uuid := gen_random_uuid();
  rep uuid := gen_random_uuid(); esc uuid := gen_random_uuid(); inv uuid;
  r jsonb; err text; n integer;
  passed integer := 0; total integer := 0; fails text := '';
  rep_n integer; esc_n integer; inv_n integer; log_n integer; adm_n integer;
begin
  -- ---------- fixtures (as the database owner) ----------
  insert into public.characters (id, owner_id, name, visibility) values
    (c_chat, a, 'T Chat', 'private'), (c_mem, a, 'T Mem', 'private'), (c_pro, a, 'T Pro', 'private'),
    (c_share, a, 'T Share', 'private'), (c_rep, a, 'T Rep', 'private'), (c_b, b, 'T Other', 'private'),
    (c_retire, a, 'T Retire', 'private');
  insert into public.characters (id, owner_id, name, visibility, is_system) values (c_noowner, null, 'T NoOwner', 'private', false);
  insert into public.sessions (id, user_id, character_id) values (s_chat, a, c_chat);
  insert into public.messages (session_id, role, content) values (s_chat, 'user', 'hello');
  insert into public.scheduled_messages (user_id, character_id, session_id, kind, status, event_title, event_at, due_at, idempotency_key)
    values (a, c_chat, s_chat, 'reminder', 'pending', 'test', now() + interval '1 day', now() + interval '1 day', gen_random_uuid()::text);
  insert into public.conversation_summaries (session_id, user_id, character_id, summary) values (s_chat, a, c_chat, 'they said hello');
  insert into public.character_memories (id, user_id, character_id, content) values
    (mem_a, a, c_chat, 'likes tea'), (mem_rep, a, c_rep, 'likes rain'), (mem_b, b, c_b, 'likes sun');
  insert into public.character_memories (id, user_id, character_id, content) values (gen_random_uuid(), a, c_mem, 'likes jazz');
  insert into public.proactive_character_settings (user_id, character_id, enabled) values (a, c_pro, true);
  insert into public.memory_shares (memory_id, recipient_character_id, user_id) values (mem_a, c_share, a);
  insert into public.reports (id, reporter_id, character_id, character_name, category, reason, evidence_count) values (rep, b, c_rep, 'T Rep', 'impersonation', 'test', 1);
  insert into public.escalations (id, created_by, character_id, report_id, summary, status) values (esc, adm, c_rep, rep, 'open case', 'open');
  select id into inv from public.synthia_investigations where report_id = rep;
  if inv is null then
    insert into public.synthia_investigations (report_id, escalation_id, subject_character_id, summary) values (rep, esc, c_rep, 'look') returning id into inv;
  else
    update public.synthia_investigations set subject_character_id = c_rep where id = inv;
  end if;
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values (u, 'hd-test-' || u || '@example.invalid', 'authenticated', 'authenticated', '{"provider":"google"}'::jsonb);
  insert into public.characters (id, owner_id, name, visibility) values (c_u1, u, 'T U1', 'private'), (c_u2, u, 'T U2', 'public'), (c_u3, u, 'T U3', 'private');
  insert into public.sessions (id, user_id, character_id) values (s_u, u, c_u1), (s_ub, b, c_u2);
  insert into public.messages (session_id, role, content) values (s_u, 'user', 'x'), (s_ub, 'user', 'y');
  insert into public.character_memories (id, user_id, character_id, content) values (mem_u, u, c_u3, 'gone with the account');
  insert into public.proactive_character_settings (user_id, character_id, enabled) values (u, c_u3, true);

  select count(*) into rep_n from public.reports;
  select count(*) into esc_n from public.escalations;
  select count(*) into inv_n from public.synthia_investigations;
  select count(*) into log_n from public.character_removal_log;
  select count(*) into adm_n from public.platform_admins;

  -- ---------- as the creator, through the API role ----------
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);

  total := total + 1; -- 1 a character with chats cannot be deleted
  delete from public.characters where id = c_chat;
  reset role;
  if exists (select 1 from public.characters where id = c_chat) and exists (select 1 from public.sessions where id = s_chat)
     and exists (select 1 from public.messages where session_id = s_chat)
     and exists (select 1 from public.scheduled_messages where character_id = c_chat)
     and exists (select 1 from public.conversation_summaries where character_id = c_chat) then passed := passed + 1; else fails := fails || ' 1'; end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  total := total + 1; -- 2 no chats but a memory: blocked with a clear error, memory kept
  err := null;
  begin delete from public.characters where id = c_mem; exception when others then err := sqlerrm; end;
  reset role;
  if err = 'character_delete_blocked' and exists (select 1 from public.characters where id = c_mem)
     and exists (select 1 from public.character_memories where character_id = c_mem) then passed := passed + 1; else fails := fails || ' 2:' || coalesce(err, 'no error'); end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  total := total + 1; -- 3 no chats but a proactive setting: blocked, setting kept
  err := null;
  begin delete from public.characters where id = c_pro; exception when others then err := sqlerrm; end;
  reset role;
  if err = 'character_delete_blocked' and exists (select 1 from public.characters where id = c_pro)
     and exists (select 1 from public.proactive_character_settings where character_id = c_pro) then passed := passed + 1; else fails := fails || ' 3:' || coalesce(err, 'no error'); end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  total := total + 1; -- 4 no chats but a shared memory: blocked, share kept
  err := null;
  begin delete from public.characters where id = c_share; exception when others then err := sqlerrm; end;
  reset role;
  if err = 'character_delete_blocked' and exists (select 1 from public.characters where id = c_share)
     and exists (select 1 from public.memory_shares where recipient_character_id = c_share) then passed := passed + 1; else fails := fails || ' 4:' || coalesce(err, 'no error'); end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  total := total + 1; -- 5 a character with a report, escalation and investigation: blocked, references kept
  err := null;
  begin delete from public.characters where id = c_rep; exception when others then err := sqlerrm; end;
  reset role;
  if err = 'character_delete_blocked'
     and exists (select 1 from public.reports where id = rep and character_id = c_rep)
     and exists (select 1 from public.escalations where id = esc and character_id = c_rep)
     and exists (select 1 from public.synthia_investigations where id = inv and subject_character_id = c_rep)
     and exists (select 1 from public.character_memories where character_id = c_rep) then passed := passed + 1; else fails := fails || ' 5:' || coalesce(err, 'no error'); end if;

  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  total := total + 1; -- 6 even a plain character with nothing attached cannot be hard deleted through the API
  err := null;
  begin delete from public.characters where id = c_retire; exception when others then err := sqlerrm; end;
  reset role;
  if err = 'character_delete_blocked' and exists (select 1 from public.characters where id = c_retire) then passed := passed + 1; else fails := fails || ' 6:' || coalesce(err, 'no error'); end if;

  -- ---------- other routes ----------
  total := total + 1; -- 7 the database owner session cannot delete one either
  err := null;
  begin delete from public.characters where id = c_mem; exception when others then err := sqlerrm; end;
  if err = 'character_delete_blocked' and exists (select 1 from public.characters where id = c_mem) then passed := passed + 1; else fails := fails || ' 7:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 8 the service role (server code) cannot delete one either
  err := null;
  set local role service_role;
  begin delete from public.characters where id = c_mem; exception when others then err := sqlerrm; end;
  reset role;
  if err = 'character_delete_blocked' and exists (select 1 from public.characters where id = c_mem) then passed := passed + 1; else fails := fails || ' 8:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 9 a character with no owner is never deletable
  err := null;
  begin delete from public.characters where id = c_noowner; exception when others then err := sqlerrm; end;
  if err = 'character_delete_blocked' and exists (select 1 from public.characters where id = c_noowner) then passed := passed + 1; else fails := fails || ' 9:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 10 the anon role cannot delete anything
  err := null;
  set local role anon;
  begin delete from public.characters where id = c_mem; exception when others then err := sqlerrm; end;
  reset role;
  if exists (select 1 from public.characters where id = c_mem) then passed := passed + 1; else fails := fails || ' 10'; end if;

  total := total + 1; -- 11 a user cannot make the exception true by handing the character to a missing owner
  err := null;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin update public.characters set owner_id = gen_random_uuid() where id = c_mem; exception when others then err := sqlerrm; end;
  reset role;
  if err is not null and exists (select 1 from public.characters where id = c_mem and owner_id = a) then passed := passed + 1; else fails := fails || ' 11:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 12 a signed in user cannot delete an account row directly to trigger the exception
  err := null;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin delete from auth.users where id = a; exception when others then err := sqlerrm; end;
  reset role;
  if err is not null and err like '%permission denied%' and exists (select 1 from auth.users where id = a) and exists (select 1 from public.characters where id = c_mem) then passed := passed + 1; else fails := fails || ' 12:' || coalesce(err, 'no error'); end if;

  -- ---------- one user cannot touch another user's character ----------
  total := total + 1; -- 13 user A cannot delete user B's character (and B's memory stays)
  err := null;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin delete from public.characters where id = c_b; exception when others then err := sqlerrm; end;
  reset role;
  if exists (select 1 from public.characters where id = c_b) and exists (select 1 from public.character_memories where character_id = c_b) then passed := passed + 1; else fails := fails || ' 13:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 14 and B, the owner, cannot delete it either (blocked by the trigger)
  err := null;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  begin delete from public.characters where id = c_b; exception when others then err := sqlerrm; end;
  reset role;
  if err = 'character_delete_blocked' and exists (select 1 from public.characters where id = c_b) then passed := passed + 1; else fails := fails || ' 14:' || coalesce(err, 'no error'); end if;

  -- ---------- the normal route still works ----------
  total := total + 1; -- 15 the creator can retire their own character normally
  err := null;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin r := public.retire_character(c_retire, 'no longer needed', 'RETIRE'); exception when others then err := sqlerrm; end;
  reset role;
  if err is null and (r->>'ok')::boolean and exists (select 1 from public.characters where id = c_retire and retired_at is not null) then passed := passed + 1; else fails := fails || ' 15:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 16 a retired character is still not hard deletable
  err := null;
  begin delete from public.characters where id = c_retire; exception when others then err := sqlerrm; end;
  if err = 'character_delete_blocked' and exists (select 1 from public.characters where id = c_retire) then passed := passed + 1; else fails := fails || ' 16:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 17 the admin role cannot hard delete through the API either
  err := null;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  begin delete from public.characters where id = c_mem; exception when others then err := sqlerrm; end;
  reset role;
  if exists (select 1 from public.characters where id = c_mem) then passed := passed + 1; else fails := fails || ' 17:' || coalesce(err, 'no error'); end if;

  -- ---------- account deletion ----------
  total := total + 1; -- 18 delete_my_account still deletes the account and cascades to its characters and their records
  err := null;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  begin r := public.delete_my_account('DELETE'); exception when others then err := sqlerrm; end;
  reset role;
  if err is null and (r->>'ok')::boolean and not exists (select 1 from auth.users where id = u)
     and not exists (select 1 from public.characters where id in (c_u1, c_u2, c_u3)) then passed := passed + 1; else fails := fails || ' 18:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 19 their chats, messages, memories and proactive settings went with it
  if not exists (select 1 from public.sessions where id in (s_u, s_ub))
     and not exists (select 1 from public.messages where session_id in (s_u, s_ub))
     and not exists (select 1 from public.character_memories where id = mem_u)
     and not exists (select 1 from public.proactive_character_settings where character_id = c_u3) then passed := passed + 1; else fails := fails || ' 19'; end if;

  total := total + 1; -- 20 nobody else's characters or data were touched by that deletion
  if exists (select 1 from public.characters where id in (c_chat, c_mem, c_pro, c_share, c_rep, c_b, c_retire, c_noowner))
     and exists (select 1 from auth.users where id in (a, b)) then passed := passed + 1; else fails := fails || ' 20'; end if;

  total := total + 1; -- 21 a non admin cannot use delete_my_account on someone else (it only ever acts on the caller)
  err := null;
  set local role authenticated;
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  begin r := public.delete_my_account('DELETE'); exception when others then err := sqlerrm; end;
  reset role;
  if err is null and (r->>'reason') = 'admin_account' and exists (select 1 from auth.users where id = adm) then passed := passed + 1; else fails := fails || ' 21:' || coalesce(err, 'no error'); end if;

  -- ---------- history untouched ----------
  total := total + 1; -- 22 reports, escalations, investigations and admin records are exactly as they were (plus the one retire log line)
  if (select count(*) from public.reports) = rep_n and (select count(*) from public.escalations) = esc_n
     and (select count(*) from public.synthia_investigations) = inv_n and (select count(*) from public.platform_admins) = adm_n
     and (select count(*) from public.character_removal_log) = log_n + 1
     and exists (select 1 from public.reports where id = rep and character_id = c_rep)
     and exists (select 1 from public.escalations where id = esc and character_id = c_rep) then passed := passed + 1; else fails := fails || ' 22'; end if;

  raise exception 'RESULT %/% passed%', passed, total, case when fails = '' then '' else ' FAILED:' || fails end;
end
$test$;
