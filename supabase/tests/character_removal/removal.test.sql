-- Character and avatar removal: database tests.
--
-- Run this AFTER the migration 20270101100000_character_removal.sql AND 20270102100000_character_hard_delete_block.sql, in one go. It builds its own fixtures
-- (characters, chats, a report, a reminder) inside a transaction, checks every rule as the right person, and ends by
-- raising an error whose message is the result, so NOTHING it does is kept. It never touches existing rows.
--
-- It needs three real accounts: one creator (not an admin), one other person (not an admin) and one admin.
-- Replace the three ids below when running it somewhere else.
--
-- A passing run ends with:  RESULT 33/33 passed

do $test$
declare
  a uuid := '69ca3818-cc3a-4af6-993c-ab1b3860126a';      -- creator, not an admin
  b uuid := '631c78af-7557-45fb-98a4-537593a22b48';      -- someone else, not an admin
  adm uuid := '0bfa53df-8f1c-4d7d-a873-264aacd072c7';    -- admin
  url_up text := 'https://x.supabase.co/storage/v1/object/public/character-avatars/';
  c_up uuid := gen_random_uuid();       -- private, has an upload, one chat
  c_lib1 uuid := gen_random_uuid();     -- private, library picture shared with c_lib2
  c_lib2 uuid := gen_random_uuid();
  c_sh1 uuid := gen_random_uuid();      -- two characters pointing at the same upload file
  c_sh2 uuid := gen_random_uuid();
  c_pub uuid := gen_random_uuid();      -- public, someone else has a chat
  c_rep uuid := gen_random_uuid();      -- private, has an open report
  c_empty uuid := gen_random_uuid();    -- private, never chatted
  c_upload_admin uuid := gen_random_uuid();
  c_dis uuid := gen_random_uuid();      -- private, only a dismissed escalation and a resolved report
  u uuid := gen_random_uuid();          -- a throwaway account for the account deletion check
  c_u_priv uuid := gen_random_uuid(); c_u_pub uuid := gen_random_uuid();
  s_u uuid := gen_random_uuid(); s_upub uuid := gen_random_uuid();
  esc uuid := gen_random_uuid(); esc_dis uuid := gen_random_uuid(); inv uuid; rep_res uuid := gen_random_uuid();
  s_up uuid := gen_random_uuid();
  s_pub uuid := gen_random_uuid();
  s_rep uuid := gen_random_uuid();
  sm uuid := gen_random_uuid();
  rep uuid := gen_random_uuid();
  r jsonb;
  err text;
  n integer;
  passed integer := 0;
  total integer := 0;
  fails text := '';
  msgs_before integer; mem_before integer; sess_before integer;
  ok boolean; lib_before integer;
begin
  select count(*) into lib_before from public.characters where avatar_url = '/avatars/avatar-02.webp';
  -- ---------- fixtures (as the database owner) ----------
  insert into public.characters (id, owner_id, name, visibility, avatar_url) values
    (c_up, a, 'T Upload', 'private', url_up || a || '/' || c_up || '-1.webp'),
    (c_lib1, a, 'T Lib1', 'private', '/avatars/avatar-02.webp'),
    (c_lib2, a, 'T Lib2', 'private', '/avatars/avatar-02.webp'),
    (c_sh1, a, 'T Shared1', 'private', url_up || a || '/' || c_sh1 || '-1.webp'),
    (c_sh2, a, 'T Shared2', 'private', url_up || a || '/' || c_sh1 || '-1.webp'),
    (c_pub, a, 'T Public', 'public', '/avatars/avatar-03.webp'),
    (c_rep, a, 'T Reported', 'private', '/avatars/avatar-04.webp'),
    (c_empty, a, 'T Empty', 'private', null),
    (c_upload_admin, a, 'T AdminPic', 'private', url_up || a || '/' || c_upload_admin || '-1.webp');
  insert into public.sessions (id, user_id, character_id) values (s_up, a, c_up), (s_pub, b, c_pub), (s_rep, a, c_rep);
  insert into public.messages (session_id, role, content) values (s_up, 'user', 'hello'), (s_up, 'character', 'hi'), (s_pub, 'user', 'yo');
  insert into public.character_memories (user_id, character_id, content) values (a, c_up, 'likes tea');
  insert into public.reports (id, reporter_id, character_id, character_name, category, reason, evidence_count) values (rep, b, c_rep, 'T Reported', 'impersonation', 'test', 1);
  insert into public.scheduled_messages (id, user_id, character_id, session_id, kind, status, event_title, event_at, due_at, idempotency_key)
    values (sm, a, c_up, s_up, 'reminder', 'pending', 'test', now() + interval '1 day', now() + interval '1 day', gen_random_uuid()::text);
  insert into public.proactive_character_settings (user_id, character_id, enabled) values (a, c_up, true);
  insert into public.characters (id, owner_id, name, visibility, avatar_url) values (c_dis, a, 'T Dismissed', 'private', null);
  insert into public.sessions (user_id, character_id) values (a, c_dis);
  insert into public.reports (id, reporter_id, character_id, character_name, category, reason, evidence_count, status) values (rep_res, b, c_dis, 'T Dismissed', 'other', 'old', 1, 'resolved');
  insert into public.escalations (id, created_by, character_id, report_id, summary, status) values (esc, adm, c_rep, rep, 'open case', 'open');
  insert into public.escalations (id, created_by, character_id, report_id, summary, status) values (esc_dis, adm, c_dis, rep_res, 'old case', 'dismissed');
  select id into inv from public.synthia_investigations where report_id = rep;   -- a trigger may already have opened one
  if inv is null then
    insert into public.synthia_investigations (report_id, escalation_id, subject_character_id, summary) values (rep, esc, c_rep, 'look at it') returning id into inv;
  else
    update public.synthia_investigations set subject_character_id = c_rep, escalation_id = esc where id = inv;
  end if;
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values (u, 'removal-test-' || u || '@example.invalid', 'authenticated', 'authenticated', '{"provider":"google"}'::jsonb);  -- non-email provider skips the sign-up age gate; the gate itself is untouched
  insert into public.characters (id, owner_id, name, visibility) values (c_u_priv, u, 'T UPriv', 'private'), (c_u_pub, u, 'T UPub', 'public');
  insert into public.sessions (id, user_id, character_id) values (s_u, u, c_u_priv), (s_upub, b, c_u_pub);
  insert into public.messages (session_id, role, content) values (s_u, 'user', 'x'), (s_upub, 'user', 'y');

  select count(*) into msgs_before from public.messages where session_id = s_up;
  select count(*) into mem_before from public.character_memories where character_id = c_up;
  select count(*) into sess_before from public.sessions where character_id = c_up;

  -- ---------- 1. picture removal ----------
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;

  total := total + 1; -- 1 creator removes own upload, file is deletable, character intact
  r := public.remove_character_picture(c_up);
  ok := (r->>'changed')::boolean and r->>'file_path' = a || '/' || c_up || '-1.webp';
  select count(*) = msgs_before into ok from public.messages where session_id = s_up and ok;
  if ok and exists (select 1 from public.characters where id = c_up and avatar_url is null and name = 'T Upload' and retired_at is null) then passed := passed + 1; else fails := fails || ' 1'; end if;

  total := total + 1; -- 2 repeat is safe
  r := public.remove_character_picture(c_up);
  if not (r->>'changed')::boolean then passed := passed + 1; else fails := fails || ' 2'; end if;

  total := total + 1; -- 3 library picture: detached, file never deletable, the other character keeps it
  r := public.remove_character_picture(c_lib1);
  if (r->>'changed')::boolean and r->>'file_path' is null and not (r->>'file_left_for_cleanup')::boolean
     and exists (select 1 from public.characters where id = c_lib2 and avatar_url = '/avatars/avatar-02.webp') then passed := passed + 1; else fails := fails || ' 3'; end if;

  total := total + 1; -- 4 an upload used by two characters is not deletable
  r := public.remove_character_picture(c_sh1);
  if (r->>'changed')::boolean and r->>'file_path' is null and (r->>'file_left_for_cleanup')::boolean
     and exists (select 1 from public.characters where id = c_sh2 and avatar_url like '%' || c_sh1 || '%') then passed := passed + 1; else fails := fails || ' 4'; end if;

  total := total + 1; -- 5 the second character cannot delete a file that is not named for it
  r := public.remove_character_picture(c_sh2);
  if (r->>'changed')::boolean and r->>'file_path' is null then passed := passed + 1; else fails := fails || ' 5'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  total := total + 1; -- 6 someone else cannot remove another person's picture
  err := null;
  begin perform public.remove_character_picture(c_pub); exception when others then err := sqlerrm; end;
  if err = 'not_allowed' and exists (select 1 from public.characters where id = c_pub and avatar_url is not null) then passed := passed + 1; else fails := fails || ' 6'; end if;

  -- ---------- 2. creator retire ----------
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);

  total := total + 1; -- 7 wrong confirmation is refused
  err := null;
  begin perform public.retire_character(c_up, null, 'yes'); exception when others then err := sqlerrm; end;
  if err = 'invalid_argument' then passed := passed + 1; else fails := fails || ' 7'; end if;

  total := total + 1; -- 8 creator retires a private character, nothing is deleted
  r := public.retire_character(c_up, null, 'RETIRE');
  select count(*) into n from public.messages where session_id = s_up;
  if (r->>'changed')::boolean and n = msgs_before
     and (select count(*) from public.character_memories where character_id = c_up) = mem_before
     and (select count(*) from public.sessions where character_id = c_up) = sess_before
     and exists (select 1 from public.characters where id = c_up and retired_at is not null and retired_by = a and retired_reason = 'Removed by its creator') then passed := passed + 1; else fails := fails || ' 8'; end if;

  total := total + 1; -- 9 repeat is safe
  r := public.retire_character(c_up, null, 'RETIRE');
  if not (r->>'changed')::boolean then passed := passed + 1; else fails := fails || ' 9'; end if;

  total := total + 1; -- 10 its waiting reminder was cancelled (not deleted), proactive is off
  if exists (select 1 from public.scheduled_messages where id = sm and status = 'cancelled')
     and exists (select 1 from public.proactive_character_settings where character_id = c_up and not enabled) then passed := passed + 1; else fails := fails || ' 10'; end if;

  total := total + 1; -- 11 no new chat with a retired character
  err := null;
  begin insert into public.sessions (user_id, character_id) values (a, c_up); exception when others then err := sqlerrm; end;
  if err = 'character_retired' then passed := passed + 1; else fails := fails || ' 11:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 12 no new message in the old chat, and the old chat is still readable
  err := null;
  begin insert into public.messages (session_id, role, content) values (s_up, 'user', 'still there?'); exception when others then err := sqlerrm; end;
  select count(*) into n from public.messages where session_id = s_up;
  if err = 'character_retired' and n = msgs_before then passed := passed + 1; else fails := fails || ' 12:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 13 the creator cannot edit, un-retire or republish a retired character
  err := null;
  begin update public.characters set name = 'Renamed' where id = c_up; exception when others then err := sqlerrm; end;
  if err = 'character_retired' and exists (select 1 from public.characters where id = c_up and name = 'T Upload') then passed := passed + 1; else fails := fails || ' 13'; end if;

  total := total + 1; -- 14 the creator cannot retire by editing the column directly
  update public.characters set retired_at = now() where id = c_empty;
  if exists (select 1 from public.characters where id = c_empty and retired_at is null) then passed := passed + 1; else fails := fails || ' 14'; end if;

  total := total + 1; -- 15 a character with another person's chats cannot be retired by its creator yet
  err := null;
  begin perform public.retire_character(c_pub, null, 'RETIRE'); exception when others then err := sqlerrm; end;
  if err = 'has_other_chats' and exists (select 1 from public.characters where id = c_pub and retired_at is null) then passed := passed + 1; else fails := fails || ' 15'; end if;

  total := total + 1; -- 16 a character with an open report cannot be retired by its creator
  err := null;
  begin perform public.retire_character(c_rep, null, 'RETIRE'); exception when others then err := sqlerrm; end;
  if err = 'under_review' and exists (select 1 from public.characters where id = c_rep and retired_at is null) then passed := passed + 1; else fails := fails || ' 16:' || coalesce(err, 'no error'); end if;

  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  total := total + 1; -- 17 someone else cannot retire it
  err := null;
  begin perform public.retire_character(c_empty, null, 'RETIRE'); exception when others then err := sqlerrm; end;
  if err = 'not_allowed' then passed := passed + 1; else fails := fails || ' 17'; end if;

  -- ---------- 3. hard delete hole ----------
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  total := total + 1; -- 18 cannot hard delete a character that has chats, and (since the hard delete block migration) not one that never had any either
  delete from public.characters where id = c_pub;
  begin delete from public.characters where id = c_empty; exception when others then null; end;
  reset role;   -- check as the database owner, because the creator cannot see other people's chats
  if exists (select 1 from public.characters where id = c_pub) and exists (select 1 from public.sessions where id = s_pub)
     and (select count(*) from public.messages where session_id = s_pub) = 1
     and exists (select 1 from public.characters where id = c_empty) then passed := passed + 1; else fails := fails || ' 18'; end if;
  set local role authenticated;

  -- ---------- 4. admin ----------
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);

  total := total + 1; -- 19 the owner tool needs a reason
  err := null;
  begin perform public.retire_character(c_pub, '   ', 'RETIRE'); exception when others then err := sqlerrm; end;
  if err = 'invalid_reason' then passed := passed + 1; else fails := fails || ' 19'; end if;

  total := total + 1; -- 20 the owner can retire a public character; the other person's chat and the report survive
  r := public.retire_character(c_pub, 'Test reason', 'RETIRE');
  reset role;
  if (r->>'changed')::boolean and (r->>'other_users_chats')::int = 1
     and exists (select 1 from public.sessions where id = s_pub) and (select count(*) from public.messages where session_id = s_pub) = 1
     and exists (select 1 from public.characters where id = c_pub and retired_at is not null and visibility = 'public') then passed := passed + 1; else fails := fails || ' 20'; end if;
  set local role authenticated;

  total := total + 1; -- 21 the owner can retire a character with an open report, and the report keeps its link
  r := public.retire_character(c_rep, 'Under review', 'RETIRE');
  if (r->>'changed')::boolean and (r->>'open_reports')::int = 1 and (r->>'open_escalations')::int = 1 then passed := passed + 1; else fails := fails || ' 21'; end if;

  total := total + 1; -- 22 the owner tool removes a picture, and leaves an upload for cleanup
  r := public.remove_character_picture(c_upload_admin, 'Against the rules');
  reset role;
  if (r->>'changed')::boolean and r->>'file_path' is null and (r->>'file_left_for_cleanup')::boolean
     and exists (select 1 from public.characters where id = c_upload_admin and avatar_url is null) then passed := passed + 1; else fails := fails || ' 22'; end if;
  set local role authenticated;

  total := total + 1; -- 23 the list shows the warnings the owner needs
  select count(*) into n from public.admin_list_characters('T ') where name = 'T Reported' and open_reports = 1 and retired_at is not null;
  if n = 1 and exists (select 1 from public.admin_list_characters('T Public') where other_users_chats = 1 and visibility = 'public') then passed := passed + 1; else fails := fails || ' 23'; end if;

  total := total + 1; -- 24 the log records who, what, which character and why
  select count(*) into n from public.character_removal_log where character_id in (c_up, c_pub, c_rep, c_upload_admin, c_lib1);
  if n = 6 and exists (select 1 from public.character_removal_log where character_id = c_pub and action = 'retire' and actor_role = 'admin' and actor_id = adm and reason = 'Test reason' and character_name = 'T Public')
     and exists (select 1 from public.character_removal_log where character_id = c_up and action = 'retire' and actor_role = 'creator' and actor_id = a) then passed := passed + 1; else fails := fails || ' 24:' || n; end if;

  -- ---------- 5. ordinary people ----------
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  total := total + 1; -- 25 an ordinary person cannot list characters for removal or read the log, and can still read the retired public character
  err := null;
  begin perform * from public.admin_list_characters(null); exception when others then err := sqlerrm; end;
  select count(*) into n from public.character_removal_log;
  if err = 'not_allowed' and n = 0 and exists (select 1 from public.characters where id = c_pub and retired_at is not null)
     and (select count(*) from public.messages where session_id = s_pub) = 1 then passed := passed + 1; else fails := fails || ' 25:' || coalesce(err, 'no error') || n; end if;

  total := total + 1; -- 26 the retired public character cannot take a new chat from that person either
  err := null;
  begin insert into public.sessions (user_id, character_id) values (b, c_pub); exception when others then err := sqlerrm; end;
  if err = 'character_retired' then passed := passed + 1; else fails := fails || ' 26:' || coalesce(err, 'no error'); end if;

  -- ---------- 6. extra safety checks ----------
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  total := total + 1; -- 27 the creator still reads the whole retired chat; another person still reads theirs
  select count(*) into n from public.messages where session_id = s_up;
  ok := n = msgs_before and exists (select 1 from public.sessions where id = s_up);
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  if ok and exists (select 1 from public.sessions where id = s_pub) and (select count(*) from public.messages where session_id = s_pub) = 1
     and not exists (select 1 from public.sessions where id = s_up) then passed := passed + 1; else fails := fails || ' 27'; end if;

  total := total + 1; -- 28 reports, escalations and investigations keep pointing at the retired character
  reset role;
  if exists (select 1 from public.escalations where id = esc and character_id = c_rep and status = 'open')
     and exists (select 1 from public.synthia_investigations where id = inv and subject_character_id = c_rep and report_id = rep and escalation_id = esc)
     and exists (select 1 from public.reports where id = rep and character_id = c_rep and status = 'received') then passed := passed + 1; else fails := fails || ' 28'; end if;

  total := total + 1; -- 29 a dismissed escalation and a resolved report do not block the creator
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  err := null;
  begin r := public.retire_character(c_dis, null, 'RETIRE'); exception when others then err := sqlerrm; end;
  reset role;
  if err is null and (r->>'changed')::boolean and exists (select 1 from public.escalations where id = esc_dis and character_id = c_dis and status = 'dismissed') then passed := passed + 1; else fails := fails || ' 29:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 30 no message can be written into a retired chat by anyone, even the database owner (server code)
  err := null;
  begin insert into public.messages (session_id, role, content) values (s_pub, 'character', 'late reply'); exception when others then err := sqlerrm; end;
  if err = 'character_retired' and (select count(*) from public.messages where session_id = s_pub) = 1 then passed := passed + 1; else fails := fails || ' 30:' || coalesce(err, 'no error'); end if;

  total := total + 1; -- 31 signed-out visitors cannot call any removal function
  err := null;
  set local role anon;
  begin perform public.remove_character_picture(c_pub); exception when others then err := sqlerrm; end;
  if err is not null and err like '%permission denied%' then
    err := null;
    begin perform public.retire_character(c_pub, 'x', 'RETIRE'); exception when others then err := sqlerrm; end;
    if err is not null and err like '%permission denied%' then passed := passed + 1; else fails := fails || ' 31b:' || coalesce(err, 'no error'); end if;
  else fails := fails || ' 31a:' || coalesce(err, 'no error'); end if;
  reset role;

  total := total + 1; -- 32 the shared library pictures are still in place after all the removals above
  if (select count(*) from public.characters where avatar_url = '/avatars/avatar-02.webp') = lib_before + 1
     and exists (select 1 from public.characters where id = c_lib2 and avatar_url = '/avatars/avatar-02.webp') then passed := passed + 1; else fails := fails || ' 32'; end if;

  total := total + 1; -- 33 the existing account deletion still works and still cascades as before (the new delete block does not get in its way)
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  err := null;
  begin r := public.delete_my_account('DELETE'); exception when others then err := sqlerrm; end;
  reset role;
  if err is null and (r->>'ok')::boolean
     and not exists (select 1 from auth.users where id = u)
     and not exists (select 1 from public.characters where id in (c_u_priv, c_u_pub))
     and not exists (select 1 from public.sessions where id in (s_u, s_upub))
     and exists (select 1 from public.characters where id = c_pub) and exists (select 1 from public.sessions where id = s_pub) then passed := passed + 1; else fails := fails || ' 33:' || coalesce(err, 'no error'); end if;

  raise exception 'RESULT %/% passed%', passed, total, case when fails = '' then '' else ' FAILED:' || fails end;
end
$test$;
