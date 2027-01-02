-- Character and avatar removal, phase 1.
--
-- Nothing here deletes or rewrites existing data. It adds:
--   1. Three columns on characters: retired_at, retired_by, retired_reason.
--   2. A table, character_removal_log, that records who removed what and why. It has no foreign keys on purpose,
--      so it stays readable whatever happens to the character, account or report later.
--   3. Functions that do the work on the server: remove_character_picture, retire_character, admin_list_characters.
--   4. Rules that make a retired character read only: a trigger blocks new chats, a trigger blocks new messages, and only
--      these functions can change its retired state. (Open means: report received or under review; escalation open or approved.)
--   5. One tightening: a character that has chats can no longer be hard deleted through the API. Deleting it would
--      cascade away other people's chats and memories, and unlink reports from it. (Deleting a whole account is a
--      separate flow and is not touched.)
--
-- A retired character keeps its row, its chats, its memories, its reports and its escalations.

alter table public.characters
  add column if not exists retired_at timestamptz,
  add column if not exists retired_by uuid,
  add column if not exists retired_reason text;

create table if not exists public.character_removal_log (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null,
  character_name text not null,
  character_owner uuid,
  action text not null check (action in ('remove_picture', 'retire')),
  actor_id uuid not null,
  actor_role text not null check (actor_role in ('creator', 'admin')),
  reason text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists character_removal_log_character_idx on public.character_removal_log (character_id, created_at desc);

alter table public.character_removal_log enable row level security;

create policy "Admins read character removal log" on public.character_removal_log
  for select to authenticated using ((select public.is_platform_admin()));

revoke all on table public.character_removal_log from anon, authenticated;
grant select on table public.character_removal_log to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Small helpers. They are security definer so a policy can look at chats the caller cannot see.
-- ---------------------------------------------------------------------------------------------

create or replace function public.character_has_chats(p_character uuid)
returns boolean language sql stable security definer set search_path = public as $fn$
  select exists (select 1 from public.sessions where character_id = p_character);
$fn$;

create or replace function public.session_character_retired(p_session uuid)
returns boolean language sql stable security definer set search_path = public as $fn$
  select exists (
    select 1 from public.sessions s join public.characters c on c.id = s.character_id
    where s.id = p_session and c.retired_at is not null
  );
$fn$;

revoke all on function public.character_has_chats(uuid) from public, anon;
revoke all on function public.session_character_retired(uuid) from public, anon;
grant execute on function public.character_has_chats(uuid) to authenticated;
grant execute on function public.session_character_retired(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------------------------

-- Only the removal functions may change the retired columns. A retired character cannot be edited, un-retired or
-- republished by its creator through the API.
create or replace function public._characters_retire_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  if current_setting('synthia.character_removal', true) = 'on' then
    return new;
  end if;
  if auth.uid() is not null and not coalesce(public.is_platform_admin(), false) then
    if old.retired_at is not null then
      raise exception 'character_retired' using errcode = 'P0001';
    end if;
    new.retired_at := old.retired_at;
    new.retired_by := old.retired_by;
    new.retired_reason := old.retired_reason;
  end if;
  return new;
end
$fn$;

drop trigger if exists characters_retire_guard on public.characters;
create trigger characters_retire_guard before update on public.characters
  for each row execute function public._characters_retire_guard();

-- No new chat with a retired character.
create or replace function public._sessions_block_retired()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  if exists (select 1 from public.characters where id = new.character_id and retired_at is not null) then
    raise exception 'character_retired' using errcode = 'P0001';
  end if;
  return new;
end
$fn$;

drop trigger if exists sessions_block_retired on public.sessions;
create trigger sessions_block_retired before insert on public.sessions
  for each row execute function public._sessions_block_retired();

-- No new message in an existing chat with a retired character. The chat stays readable. This is a trigger, not a policy,
-- so it holds for every writer, including server code that uses the service role.
create or replace function public._messages_block_retired()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  if public.session_character_retired(new.session_id) then
    raise exception 'character_retired' using errcode = 'P0001';
  end if;
  return new;
end
$fn$;

drop trigger if exists messages_block_retired on public.messages;
create trigger messages_block_retired before insert on public.messages
  for each row execute function public._messages_block_retired();

-- A character that has chats cannot be hard deleted through the API.
create policy "characters_no_delete_with_chats" on public.characters
  as restrictive for delete to authenticated
  using (not public.character_has_chats(id));

-- ---------------------------------------------------------------------------------------------
-- remove_character_picture: detach the picture, keep the character.
-- ---------------------------------------------------------------------------------------------

create or replace function public.remove_character_picture(p_character_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_uid uuid := auth.uid();
  v_admin boolean := coalesce(public.is_platform_admin(), false);
  c public.characters%rowtype;
  v_url text;
  v_marker text := '/character-avatars/';
  v_at integer;
  v_path text;
  v_deletable boolean := false;
  v_in_use boolean;
  v_role text;
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;

  select * into c from public.characters where id = p_character_id for update;
  if not found then raise exception 'character_not_found' using errcode = 'P0001'; end if;
  if c.is_system then raise exception 'system_character' using errcode = 'P0001'; end if;
  if not v_admin and c.owner_id is distinct from v_uid then raise exception 'not_allowed' using errcode = '42501'; end if;
  if c.retired_at is not null and not v_admin then raise exception 'character_retired' using errcode = 'P0001'; end if;
  v_role := case when v_admin and c.owner_id is distinct from v_uid then 'admin' else 'creator' end;
  if v_role = 'admin' and char_length(btrim(coalesce(p_reason, ''))) < 1 then raise exception 'invalid_reason' using errcode = 'P0001'; end if;

  -- Nothing to remove: a repeat request is safe.
  if c.avatar_url is null then
    return jsonb_build_object('ok', true, 'changed', false);
  end if;

  v_url := c.avatar_url;
  perform set_config('synthia.character_removal', 'on', true);
  update public.characters set avatar_url = null where id = c.id;
  perform set_config('synthia.character_removal', 'off', true);

  -- Is the file safe to delete? Only an upload that lives in the owner's folder, is named for this character, and is not
  -- referenced by any other character. The shared library pictures are never deletable.
  v_at := position(v_marker in v_url);
  if v_at > 0 then
    v_path := split_part(substr(v_url, v_at + char_length(v_marker)), '?', 1);
    v_in_use := exists (select 1 from public.characters where avatar_url = v_url and id <> c.id);
    v_deletable := not v_in_use
      and c.owner_id is not null
      and v_path like c.owner_id::text || '/' || c.id::text || '-%';
  end if;

  insert into public.character_removal_log (character_id, character_name, character_owner, action, actor_id, actor_role, reason, details)
  values (c.id, c.name, c.owner_id, 'remove_picture', v_uid, v_role, nullif(btrim(coalesce(p_reason, '')), ''),
    jsonb_build_object('had_upload', v_at > 0, 'file_deletable', v_deletable, 'visibility', c.visibility));

  return jsonb_build_object(
    'ok', true,
    'changed', true,
    -- Only the creator's own session can delete the file (storage rules), so an admin gets no path and the file is left for cleanup.
    'file_path', case when v_deletable and v_uid = c.owner_id then v_path else null end,
    'file_left_for_cleanup', v_at > 0 and not (v_deletable and v_uid = c.owner_id)
  );
end
$fn$;

-- ---------------------------------------------------------------------------------------------
-- retire_character: remove a character from use without deleting anything.
-- ---------------------------------------------------------------------------------------------

create or replace function public.retire_character(p_character_id uuid, p_reason text, p_confirm text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  v_uid uuid := auth.uid();
  v_admin boolean := coalesce(public.is_platform_admin(), false);
  c public.characters%rowtype;
  v_role text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_chats integer;
  v_other integer;
  v_memories integer;
  v_reports integer;
  v_open_reports integer;
  v_open_escalations integer;
  v_cancelled integer;
  v_proactive integer;
begin
  if v_uid is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_confirm is distinct from 'RETIRE' then raise exception 'invalid_argument' using errcode = '22023'; end if;
  if char_length(v_reason) > 1000 then raise exception 'invalid_reason' using errcode = 'P0001'; end if;

  select * into c from public.characters where id = p_character_id for update;
  if not found then raise exception 'character_not_found' using errcode = 'P0001'; end if;
  if c.is_system then raise exception 'system_character' using errcode = 'P0001'; end if;
  if not v_admin and c.owner_id is distinct from v_uid then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_role := case when v_admin and c.owner_id is distinct from v_uid then 'admin' else 'creator' end;
  if v_role = 'admin' and char_length(v_reason) < 1 then raise exception 'invalid_reason' using errcode = 'P0001'; end if;

  -- A repeat request is safe and changes nothing.
  if c.retired_at is not null then
    return jsonb_build_object('ok', true, 'changed', false, 'retired_at', c.retired_at);
  end if;

  select count(*), count(*) filter (where user_id is distinct from c.owner_id)
    into v_chats, v_other from public.sessions where character_id = c.id;
  select count(*) into v_memories from public.character_memories where character_id = c.id;
  select count(*), count(*) filter (where status in ('received', 'under_review'))
    into v_reports, v_open_reports from public.reports where character_id = c.id;
  select count(*) into v_open_escalations from public.escalations where character_id = c.id and status in ('open', 'approved');

  -- A creator may not remove a character while someone else has chats with it (that needs the later, separately
  -- approved phase), or while a report or escalation about it is still open. The owner tool is not held back by either.
  if v_role = 'creator' then
    if v_other > 0 then raise exception 'has_other_chats' using errcode = 'P0001'; end if;
    if v_open_reports > 0 or v_open_escalations > 0 then raise exception 'under_review' using errcode = 'P0001'; end if;
  end if;

  perform set_config('synthia.character_removal', 'on', true);
  update public.characters
     set retired_at = now(), retired_by = v_uid,
         retired_reason = coalesce(nullif(v_reason, ''), 'Removed by its creator')
   where id = c.id;
  perform set_config('synthia.character_removal', 'off', true);

  -- A retired character sends nothing more: its waiting reminders are cancelled and its proactive setting is switched off.
  -- Nothing is deleted.
  update public.scheduled_messages set status = 'cancelled', cancelled_at = now()
   where character_id = c.id and status in ('pending', 'awaiting_confirmation');
  get diagnostics v_cancelled = row_count;
  update public.proactive_character_settings set enabled = false, updated_at = now()
   where character_id = c.id and enabled;
  get diagnostics v_proactive = row_count;

  insert into public.character_removal_log (character_id, character_name, character_owner, action, actor_id, actor_role, reason, details)
  values (c.id, c.name, c.owner_id, 'retire', v_uid, v_role, nullif(v_reason, ''),
    jsonb_build_object('visibility', c.visibility, 'chats', v_chats, 'other_users_chats', v_other, 'memories', v_memories,
      'reports', v_reports, 'open_reports', v_open_reports, 'open_escalations', v_open_escalations,
      'cancelled_reminders', v_cancelled, 'proactive_switched_off', v_proactive));

  return jsonb_build_object('ok', true, 'changed', true, 'retired_at', now(), 'chats', v_chats, 'other_users_chats', v_other,
    'memories', v_memories, 'reports', v_reports, 'open_reports', v_open_reports, 'open_escalations', v_open_escalations);
end
$fn$;

-- ---------------------------------------------------------------------------------------------
-- admin_list_characters: what the owner sees before acting.
-- ---------------------------------------------------------------------------------------------

create or replace function public.admin_list_characters(p_query text default null)
returns table (
  id uuid, name text, visibility text, is_system boolean, owner_id uuid, owner_email text, has_upload boolean,
  has_picture boolean, retired_at timestamptz, retired_reason text, chats bigint, other_users_chats bigint,
  memories bigint, reports bigint, open_reports bigint, open_escalations bigint, investigations bigint, created_at timestamptz
) language plpgsql stable security definer set search_path = public, auth, pg_temp as $fn$
declare v_q text := btrim(coalesce(p_query, ''));
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query
  select c.id, c.name, c.visibility, c.is_system, c.owner_id, u.email::text,
    coalesce(c.avatar_url like '%/character-avatars/%', false), c.avatar_url is not null, c.retired_at, c.retired_reason,
    (select count(*) from public.sessions s where s.character_id = c.id),
    (select count(*) from public.sessions s where s.character_id = c.id and s.user_id is distinct from c.owner_id),
    (select count(*) from public.character_memories m where m.character_id = c.id),
    (select count(*) from public.reports r where r.character_id = c.id),
    (select count(*) from public.reports r where r.character_id = c.id and r.status in ('received', 'under_review')),
    (select count(*) from public.escalations e where e.character_id = c.id and e.status in ('open', 'approved')),
    (select count(*) from public.synthia_investigations i where i.subject_character_id = c.id),
    c.created_at
  from public.characters c
  left join auth.users u on u.id = c.owner_id
  where not c.is_system
    and (v_q = '' or c.name ilike '%' || v_q || '%' or c.id::text like v_q || '%')
  order by (c.retired_at is not null), c.created_at desc
  limit 100;
end
$fn$;

revoke all on function public.remove_character_picture(uuid, text) from public, anon;
revoke all on function public.retire_character(uuid, text, text) from public, anon;
revoke all on function public.admin_list_characters(text) from public, anon;
grant execute on function public.remove_character_picture(uuid, text) to authenticated;
grant execute on function public.retire_character(uuid, text, text) to authenticated;
grant execute on function public.admin_list_characters(text) to authenticated;
