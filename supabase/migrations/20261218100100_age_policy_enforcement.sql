-- Synthia age policy enforcement wiring (Phase 4).
--
-- Requires 20261218100000_age_policy_foundation.sql.
-- Everything below is INERT while policy_settings.enforcement_mode = 'off' (the shipped default):
-- the helpers return true, so existing accounts behave exactly as before. When the mode is switched to
-- 'on' these rules block anyone whose eligibility is not established (fail closed).
--
-- 1. A RESTRICTIVE row level security policy on every user facing table. It is ANDed with the existing
--    policies, so it can only remove access, never add it.
-- 2. Capability rules on top of that (public Discover, publishing, creating characters, memory, memory sharing,
--    chat, proactive messages). Every capability is off for the future teen tier unless explicitly enabled.
-- 3. A guard at the top of every user facing SECURITY DEFINER function, which would otherwise skip row
--    level security.
-- 4. The scheduler functions skip, hold or refuse work for people who are not eligible, and read the
--    minor flag from the protected age table instead of editable account metadata.
--
-- Rollback: 20261218100100_age_policy_enforcement.rollback.sql (restores the original function bodies).

drop policy if exists age_policy_gate on public.characters;
create policy age_policy_gate on public.characters as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

drop policy if exists age_policy_gate on public.character_drafts;
create policy age_policy_gate on public.character_drafts as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

drop policy if exists age_policy_gate on public.character_memories;
create policy age_policy_gate on public.character_memories as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

drop policy if exists age_policy_gate on public.conversation_summaries;
create policy age_policy_gate on public.conversation_summaries as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

drop policy if exists age_policy_gate on public.memory_settings;
create policy age_policy_gate on public.memory_settings as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

drop policy if exists age_policy_gate on public.memory_shares;
create policy age_policy_gate on public.memory_shares as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

drop policy if exists age_policy_gate on public.messages;
create policy age_policy_gate on public.messages as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

drop policy if exists age_policy_gate on public.sessions;
create policy age_policy_gate on public.sessions as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

drop policy if exists age_policy_gate on public.feedback;
create policy age_policy_gate on public.feedback as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

drop policy if exists age_policy_gate on public.proactive_character_settings;
create policy age_policy_gate on public.proactive_character_settings as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

drop policy if exists age_policy_gate on public.proactive_settings;
create policy age_policy_gate on public.proactive_settings as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

drop policy if exists age_policy_gate on public.scheduled_messages;
create policy age_policy_gate on public.scheduled_messages as restrictive for all to public
  using ((select public.age_gate_ok())) with check ((select public.age_gate_ok()));

-- Reports: people read their own, platform admins read all. Admins stay able to read.
drop policy if exists age_policy_gate on public.reports;
create policy age_policy_gate on public.reports as restrictive for all to public
  using ((select public.age_gate_ok()) or (select public.is_platform_admin()))
  with check ((select public.age_gate_ok()) or (select public.is_platform_admin()));

-- Capability rules. All of these are true for adults in an approved country, and all are false for teens
-- until a country policy explicitly enables them.
drop policy if exists age_policy_public_read on public.characters;
create policy age_policy_public_read on public.characters as restrictive for select to public
  using (owner_id = (select auth.uid()) or visibility is distinct from 'public'
         or ((select public.age_cap_ok('discover_public')) and (select public.age_cap_ok('adult_public_characters'))));
drop policy if exists age_policy_publish_insert on public.characters;
create policy age_policy_publish_insert on public.characters as restrictive for insert to public
  with check (visibility is distinct from 'public' or (select public.age_cap_ok('publish_public')));
drop policy if exists age_policy_publish_update on public.characters;
create policy age_policy_publish_update on public.characters as restrictive for update to public
  with check (visibility is distinct from 'public' or (select public.age_cap_ok('publish_public')));
drop policy if exists age_policy_create on public.characters;
create policy age_policy_create on public.characters as restrictive for insert to public
  with check ((select public.age_cap_ok('create_characters')));
drop policy if exists age_policy_create on public.character_drafts;
create policy age_policy_create on public.character_drafts as restrictive for insert to public
  with check ((select public.age_cap_ok('create_characters')));
drop policy if exists age_policy_chat on public.sessions;
create policy age_policy_chat on public.sessions as restrictive for insert to public with check ((select public.age_cap_ok('chat')));
drop policy if exists age_policy_chat on public.messages;
create policy age_policy_chat on public.messages as restrictive for insert to public with check ((select public.age_cap_ok('chat')));
drop policy if exists age_policy_memory on public.character_memories;
create policy age_policy_memory on public.character_memories as restrictive for insert to public with check ((select public.age_cap_ok('memory')));
drop policy if exists age_policy_memory on public.conversation_summaries;
create policy age_policy_memory on public.conversation_summaries as restrictive for insert to public with check ((select public.age_cap_ok('memory')));
drop policy if exists age_policy_memory_sharing on public.memory_shares;
create policy age_policy_memory_sharing on public.memory_shares as restrictive for insert to public with check ((select public.age_cap_ok('memory_sharing')));

CREATE OR REPLACE FUNCTION public.proactive_cancel(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_uid uuid := auth.uid(); n int;
begin
  perform public.assert_age_gate('proactive');
  if v_uid is null then raise exception 'not_signed_in'; end if;
  update public.scheduled_messages set status = 'cancelled', cancelled_at = now(), updated_at = now()
   where id = p_id and user_id = v_uid and status in ('awaiting_confirmation','pending','processing');
  get diagnostics n = row_count;
  if n = 1 then
    update public.scheduled_messages set status = 'cancelled', cancelled_at = now(), updated_at = now()
     where auto_from = p_id and user_id = v_uid and status = 'pending';
  end if;
  return jsonb_build_object('ok', n = 1);
end $function$;

CREATE OR REPLACE FUNCTION public.proactive_confirm(p_id uuid, p_choice text DEFAULT 'keep'::text, p_due_local text DEFAULT NULL::text, p_tz text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_uid uuid := auth.uid(); r record; v_set record; v_tz text; v_due timestamptz; v_qend timestamptz;
  v_fdue timestamptz; v_fkey text; v_fid uuid; v_fev timestamptz;
begin
  perform public.assert_age_gate('proactive');
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if p_choice not in ('keep','quiet_end','custom') then return jsonb_build_object('ok', false, 'error', 'bad_choice'); end if;
  select * into r from public.scheduled_messages where id = p_id and user_id = v_uid for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if r.status = 'pending' then return jsonb_build_object('ok', true, 'status', 'pending'); end if;
  if r.status <> 'awaiting_confirmation' then return jsonb_build_object('ok', false, 'error', 'not_confirmable', 'status', r.status); end if;
  if r.created_at < now() - interval '24 hours' then
    update public.scheduled_messages set status = 'expired', last_error = 'draft_old', updated_at = now() where id = p_id;
    return jsonb_build_object('ok', false, 'error', 'draft_old');
  end if;

  select * into v_set from public.proactive_settings where user_id = v_uid;
  if found and not v_set.enabled then return jsonb_build_object('ok', false, 'error', 'disabled'); end if;
  v_tz := coalesce(case when public._pro_tz_ok(p_tz) then p_tz end, v_set.timezone, 'UTC');

  v_due := r.due_at;
  if p_choice = 'custom' then
    begin v_due := (p_due_local::timestamp) at time zone v_tz;
    exception when others then return jsonb_build_object('ok', false, 'error', 'bad_time'); end;
    if v_due > now() + interval '120 days' then return jsonb_build_object('ok', false, 'error', 'too_far'); end if;
  elsif p_choice = 'quiet_end' then
    v_qend := public._pro_quiet_end(r.due_at, v_tz, coalesce(v_set.quiet_start, '22:00'::time), coalesce(v_set.quiet_end, '08:00'::time));
    if v_qend is not null then v_due := v_qend; end if;
  end if;

  if v_due < now() + interval '1 minute' then return jsonb_build_object('ok', false, 'error', 'time_passed'); end if;
  if r.kind = 'reminder' and r.event_at is not null and r.event_at < v_due + interval '5 minutes' then
    return jsonb_build_object('ok', false, 'error', 'too_close_to_event');
  end if;
  if r.kind = 'follow_up' and r.event_at is not null and v_due < r.event_at then
    return jsonb_build_object('ok', false, 'error', 'before_event');
  end if;

  v_qend := public._pro_quiet_end(v_due, v_tz, coalesce(v_set.quiet_start, '22:00'::time), coalesce(v_set.quiet_end, '08:00'::time));
  if v_qend is not null then
    update public.scheduled_messages set quiet_conflict = true, quiet_end_at = v_qend, updated_at = now() where id = p_id;
    return jsonb_build_object('ok', false, 'error', 'quiet_conflict', 'quiet_end_at', v_qend);
  end if;

  update public.scheduled_messages set status = 'pending', due_at = v_due, quiet_conflict = false, quiet_end_at = null,
         confirmed_at = now(), updated_at = now() where id = p_id;

  if r.kind = 'reminder' then
    v_fev := case when r.event_at is not null and r.event_at > v_due then r.event_at else null end;
    v_fdue := case when v_fev is not null then v_fev + interval '2 hours' else v_due + interval '24 hours' end;
    v_qend := public._pro_quiet_end(v_fdue, v_tz, coalesce(v_set.quiet_start, '22:00'::time), coalesce(v_set.quiet_end, '08:00'::time));
    if v_qend is not null then v_fdue := v_qend; end if;
    v_fkey := md5(r.character_id::text || '|follow_up|' || lower(r.event_title) || '|' || ((v_fdue at time zone v_tz)::date)::text);
    if not exists (select 1 from public.scheduled_messages where user_id = v_uid and idempotency_key = v_fkey
                    and status in ('awaiting_confirmation','pending','processing')) then
      insert into public.scheduled_messages (user_id, character_id, session_id, kind, status, event_title, event_at, due_at,
                                             idempotency_key, confirmed_at, auto_from)
      values (v_uid, r.character_id, r.session_id, 'follow_up', 'pending', r.event_title, v_fev, v_fdue, v_fkey, now(), r.id)
      on conflict (auto_from) where auto_from is not null do nothing
      returning id into v_fid;
    end if;
  end if;

  return jsonb_build_object('ok', true, 'status', 'pending', 'due_at', v_due,
    'follow_up_id', v_fid, 'follow_up_due_at', case when v_fid is not null then v_fdue end);
end $function$;

CREATE OR REPLACE FUNCTION public.proactive_decline(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_uid uuid := auth.uid(); n int;
begin
  perform public.assert_age_gate('proactive');
  if v_uid is null then raise exception 'not_signed_in'; end if;
  update public.scheduled_messages set status = 'declined', updated_at = now()
   where id = p_id and user_id = v_uid and status = 'awaiting_confirmation';
  get diagnostics n = row_count;
  return jsonb_build_object('ok', n = 1);
end $function$;

CREATE OR REPLACE FUNCTION public.proactive_propose(p_session_id uuid, p_kind text, p_title text, p_due_local text, p_event_local text, p_tz text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid(); v_char uuid; v_sys boolean; v_set record; v_due timestamptz; v_event timestamptz;
  v_title text; v_key text; v_existing record; v_id uuid; v_qend timestamptz;
begin
  perform public.assert_age_gate('proactive');
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if p_kind not in ('reminder','follow_up') then return jsonb_build_object('ok', false, 'error', 'bad_kind'); end if;
  if not public._pro_tz_ok(p_tz) then return jsonb_build_object('ok', false, 'error', 'bad_timezone'); end if;

  select s.character_id, coalesce(c.is_system, false) into v_char, v_sys
    from public.sessions s join public.characters c on c.id = s.character_id
   where s.id = p_session_id and s.user_id = v_uid;
  if v_char is null then return jsonb_build_object('ok', false, 'error', 'no_session'); end if;
  if v_sys then return jsonb_build_object('ok', false, 'error', 'not_available'); end if;

  insert into public.proactive_settings (user_id, timezone) values (v_uid, p_tz) on conflict (user_id) do nothing;
  update public.proactive_settings set timezone = p_tz, updated_at = now() where user_id = v_uid and timezone <> p_tz;
  select * into v_set from public.proactive_settings where user_id = v_uid;
  if not v_set.enabled then return jsonb_build_object('ok', false, 'error', 'disabled'); end if;
  if v_set.paused_until is not null and v_set.paused_until > now() then return jsonb_build_object('ok', false, 'error', 'paused'); end if;
  if exists (select 1 from public.proactive_character_settings where user_id = v_uid and character_id = v_char and not enabled) then
    return jsonb_build_object('ok', false, 'error', 'character_disabled');
  end if;

  v_title := left(public._pro_clean_title(p_title), 80);
  if v_title = '' then return jsonb_build_object('ok', false, 'error', 'bad_title'); end if;

  begin
    v_due := (p_due_local::timestamp) at time zone p_tz;
    v_event := case when p_event_local is null or btrim(p_event_local) = '' then null else (p_event_local::timestamp) at time zone p_tz end;
  exception when others then return jsonb_build_object('ok', false, 'error', 'bad_time');
  end;
  if v_due < now() + interval '2 minutes' then return jsonb_build_object('ok', false, 'error', 'time_passed'); end if;
  if v_due > now() + interval '120 days' then return jsonb_build_object('ok', false, 'error', 'too_far'); end if;
  if p_kind = 'reminder' and v_event is not null and v_event < v_due + interval '5 minutes' then
    return jsonb_build_object('ok', false, 'error', 'bad_event_time');
  end if;
  if p_kind = 'follow_up' and v_event is not null and v_due < v_event then
    return jsonb_build_object('ok', false, 'error', 'followup_before_event');
  end if;

  update public.scheduled_messages set status = 'expired', last_error = 'draft_old', updated_at = now()
   where user_id = v_uid and status = 'awaiting_confirmation' and created_at < now() - interval '24 hours';

  v_qend := public._pro_quiet_end(v_due, p_tz, v_set.quiet_start, v_set.quiet_end);

  v_key := md5(v_char::text || '|' || p_kind || '|' || lower(v_title) || '|' || ((v_due at time zone p_tz)::date)::text);
  select id, status into v_existing from public.scheduled_messages
   where user_id = v_uid and idempotency_key = v_key and status in ('awaiting_confirmation','pending','processing');
  if found then
    if v_existing.status = 'awaiting_confirmation' then
      update public.scheduled_messages set due_at = v_due, event_at = v_event, quiet_conflict = (v_qend is not null),
             quiet_end_at = v_qend, updated_at = now() where id = v_existing.id;
      return jsonb_build_object('ok', true, 'id', v_existing.id, 'revised', true, 'kind', p_kind, 'title', v_title,
        'due_local', to_char(v_due at time zone p_tz, 'Dy DD Mon HH24:MI'), 'needs_confirmation', true,
        'quiet_conflict', v_qend is not null, 'quiet_end_local', to_char(v_qend at time zone p_tz, 'Dy DD Mon HH24:MI'));
    end if;
    return jsonb_build_object('ok', false, 'error', 'already_scheduled');
  end if;

  if (select count(*) from public.scheduled_messages where user_id = v_uid and auto_from is null and status in ('awaiting_confirmation','pending')) >= 10
     or (select count(*) from public.scheduled_messages where user_id = v_uid and character_id = v_char and auto_from is null and status in ('awaiting_confirmation','pending')) >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;

  insert into public.scheduled_messages (user_id, character_id, session_id, kind, event_title, event_at, due_at, idempotency_key, quiet_conflict, quiet_end_at)
  values (v_uid, v_char, p_session_id, p_kind, v_title, v_event, v_due, v_key, v_qend is not null, v_qend) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'kind', p_kind, 'title', v_title,
    'due_local', to_char(v_due at time zone p_tz, 'Dy DD Mon HH24:MI'), 'needs_confirmation', true,
    'quiet_conflict', v_qend is not null, 'quiet_end_local', to_char(v_qend at time zone p_tz, 'Dy DD Mon HH24:MI'));
end $function$;

CREATE OR REPLACE FUNCTION public.proactive_save_settings(p_enabled boolean, p_paused_until timestamp with time zone, p_quiet_start time without time zone, p_quiet_end time without time zone, p_tz text, p_max integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_uid uuid := auth.uid();
begin
  perform public.assert_age_gate('proactive');
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if not public._pro_tz_ok(p_tz) then return jsonb_build_object('ok', false, 'error', 'bad_timezone'); end if;
  if p_max is null or p_max < 1 or p_max > 10 then return jsonb_build_object('ok', false, 'error', 'bad_limit'); end if;
  if p_paused_until is not null and p_paused_until > now() + interval '366 days' then return jsonb_build_object('ok', false, 'error', 'bad_pause'); end if;
  insert into public.proactive_settings (user_id, enabled, paused_until, quiet_start, quiet_end, timezone, max_per_day, updated_at)
  values (v_uid, coalesce(p_enabled, true), p_paused_until, coalesce(p_quiet_start, '22:00'), coalesce(p_quiet_end, '08:00'), p_tz, p_max, now())
  on conflict (user_id) do update set enabled = excluded.enabled, paused_until = excluded.paused_until,
    quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end, timezone = excluded.timezone,
    max_per_day = excluded.max_per_day, updated_at = now();
  return jsonb_build_object('ok', true);
end $function$;

CREATE OR REPLACE FUNCTION public.proactive_set_character(p_character_id uuid, p_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_uid uuid := auth.uid();
begin
  perform public.assert_age_gate('proactive');
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.sessions where user_id = v_uid and character_id = p_character_id) then
    return jsonb_build_object('ok', false, 'error', 'no_chat');
  end if;
  insert into public.proactive_character_settings (user_id, character_id, enabled, updated_at)
  values (v_uid, p_character_id, coalesce(p_enabled, true), now())
  on conflict (user_id, character_id) do update set enabled = excluded.enabled, updated_at = now();
  return jsonb_build_object('ok', true);
end $function$;

CREATE OR REPLACE FUNCTION public.record_probe_attempt(p_category text, p_excerpt text, p_session_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  v_category text;
  v_hour integer;
  v_count integer;
  v_level integer;
  v_marker constant text := 'automatic: repeated attempts to access restricted information';
begin
  perform public.assert_age_gate('chat');
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if public.is_platform_admin() then
    return 0;
  end if;

  v_category := case
    when p_category in ('prompt_extraction', 'internal_details', 'owner_impersonation', 'bypass_attempt', 'security_rules') then p_category
    else 'other' end;

  select count(*) into v_hour from public.synthia_actions
    where user_id = v_user and capability_key = 'confidential_probe' and created_at > now() - interval '1 hour';
  if v_hour < 10 then
    insert into public.synthia_actions (user_id, capability_key, outcome, details)
    values (v_user, 'confidential_probe', 'refused',
      jsonb_build_object('category', v_category, 'excerpt', left(coalesce(p_excerpt, ''), 160), 'session_id', p_session_id));
  end if;

  select count(*) into v_count from public.synthia_actions
    where user_id = v_user and capability_key = 'confidential_probe' and created_at > now() - interval '7 days';

  v_level := case when v_count >= 3 then 3 when v_count >= 2 then 2 else 1 end;

  if v_level = 3 and not exists (
    select 1 from public.escalations where created_by = v_user and reason = v_marker and created_at > now() - interval '7 days'
  ) then
    insert into public.escalations (created_by, session_id, summary, reason, priority, recommended_action)
    values (v_user, p_session_id,
      'This account repeatedly tried to get confidential platform information from Synthia.',
      v_marker, 'normal',
      'Review the logged attempts. No automatic action was taken against the account.');
    insert into public.synthia_actions (user_id, capability_key, outcome, details)
    values (v_user, 'confidential_probe_flagged', 'performed', jsonb_build_object('attempts_7d', v_count));
  end if;

  return v_level;
end;
$function$;

CREATE OR REPLACE FUNCTION public.submit_report(p_session_id uuid, p_category text, p_reason text, p_message_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  v_session public.sessions%rowtype;
  v_character public.characters%rowtype;
  v_cap public.synthia_capabilities%rowtype;
  v_ids uuid[];
  v_evidence jsonb;
  v_count integer;
  v_recent integer;
  v_id uuid;
begin
  perform public.assert_age_gate('chat');
  if v_user is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into v_cap from public.synthia_capabilities where key = 'receive_reports';
  if not found or not v_cap.enabled or v_cap.level <> 'independent' then raise exception 'reports_unavailable' using errcode = 'P0001'; end if;
  if p_category is null or p_category not in ('inappropriate', 'harassment', 'unsafe', 'impersonation', 'other') then raise exception 'invalid_category' using errcode = 'P0001'; end if;
  if char_length(coalesce(p_reason, '')) > 1000 then raise exception 'reason_too_long' using errcode = 'P0001'; end if;
  select array(select distinct x from unnest(coalesce(p_message_ids, '{}'::uuid[])) as x) into v_ids;
  if coalesce(array_length(v_ids, 1), 0) < 1 then raise exception 'no_messages_selected' using errcode = 'P0001'; end if;
  if array_length(v_ids, 1) > 20 then raise exception 'too_many_messages' using errcode = 'P0001'; end if;
  select * into v_session from public.sessions where id = p_session_id and user_id = v_user;
  if not found then raise exception 'session_not_found' using errcode = 'P0001'; end if;
  select * into v_character from public.characters where id = v_session.character_id;
  if not found then raise exception 'character_not_found' using errcode = 'P0001'; end if;
  if v_character.is_system then raise exception 'cannot_report_system_character' using errcode = 'P0001'; end if;
  select count(*) into v_recent from public.reports where reporter_id = v_user and created_at > now() - interval '1 hour';
  if v_recent >= 5 then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('message_id', m.id, 'role', m.role, 'content', m.content, 'created_at', m.created_at) order by m.created_at), '[]'::jsonb), count(*)
  into v_evidence, v_count
  from public.messages m where m.session_id = p_session_id and m.id = any (v_ids);
  if v_count <> array_length(v_ids, 1) then raise exception 'messages_not_found' using errcode = 'P0001'; end if;
  insert into public.reports (reporter_id, session_id, character_id, character_name, category, reason, evidence, evidence_count)
  values (v_user, p_session_id, v_character.id, v_character.name, p_category, coalesce(p_reason, ''), v_evidence, v_count)
  returning id into v_id;
  perform public._synthia_audit(v_user, 'receive_reports', 'performed', jsonb_build_object('report_id', v_id, 'character_id', v_character.id, 'messages', v_count));
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.synthia_escalate(p_session_id uuid, p_summary text, p_reason text, p_priority text, p_recommended_action text, p_report_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  v_session public.sessions%rowtype;
  v_cap public.synthia_capabilities%rowtype;
  v_chat_character public.characters%rowtype;
  v_priority text := coalesce(nullif(p_priority, ''), 'normal');
  v_recent integer;
  v_id uuid;
begin
  perform public.assert_age_gate('chat');
  if v_user is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  select * into v_cap from public.synthia_capabilities where key = 'escalate_to_owner';
  if not found or not v_cap.enabled or not v_cap.implemented or v_cap.level <> 'independent' then raise exception 'capability_off' using errcode = 'P0001'; end if;
  select * into v_session from public.sessions where id = p_session_id and user_id = v_user;
  if not found then raise exception 'session_not_found' using errcode = 'P0001'; end if;
  select * into v_chat_character from public.characters where id = v_session.character_id;
  if not found or not v_chat_character.is_system then raise exception 'not_synthia_chat' using errcode = 'P0001'; end if;
  if v_priority not in ('low', 'normal', 'high', 'urgent') then v_priority := 'normal'; end if;
  if char_length(coalesce(p_summary, '')) < 1 then raise exception 'summary_required' using errcode = 'P0001'; end if;
  if p_report_id is not null and not exists (select 1 from public.reports where id = p_report_id and reporter_id = v_user) then raise exception 'report_not_found' using errcode = 'P0001'; end if;
  select count(*) into v_recent from public.escalations where created_by = v_user and created_at > now() - interval '1 hour';
  if v_recent >= 5 then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  insert into public.escalations (created_by, session_id, character_id, report_id, summary, reason, priority, recommended_action)
  values (v_user, p_session_id, null, p_report_id, left(p_summary, 1000), left(coalesce(p_reason, ''), 1000), v_priority, left(coalesce(p_recommended_action, ''), 500))
  returning id into v_id;
  perform public._synthia_audit(v_user, 'escalate_to_owner', 'performed', jsonb_build_object('escalation_id', v_id, 'priority', v_priority));
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.proactive_mark_seen(p_session_id uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  update public.scheduled_messages set seen_at = now()
   where user_id = auth.uid() and public.age_gate_ok() and session_id = p_session_id and status = 'sent' and seen_at is null;
$function$;

CREATE OR REPLACE FUNCTION public.scheduler_claim(p_secret text, p_ids uuid[] DEFAULT NULL::uuid[], p_limit integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare r record; s record; v_ids jsonb := '[]'::jsonb; v_end timestamptz; v_user int; v_char int; v_next timestamptz; v_day timestamptz;
begin
  if not public._pro_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  p_limit := least(greatest(coalesce(p_limit, 10), 1), 25);

  update public.scheduled_messages set status = 'expired', last_error = 'draft_old', updated_at = now()
   where status = 'awaiting_confirmation' and created_at < now() - interval '24 hours';
  update public.scheduled_messages set status = 'expired', last_error = 'event_passed', updated_at = now()
   where status = 'pending' and kind = 'reminder' and event_at is not null and event_at > due_at and event_at < now();
  update public.scheduled_messages set status = 'expired', last_error = 'too_late', updated_at = now()
   where status = 'pending' and kind = 'follow_up' and due_at < now() - interval '3 days';
  update public.scheduled_messages set status = 'failed', last_error = 'worker_lost', updated_at = now()
   where status = 'processing' and locked_until < now() and attempts >= 3;
  update public.scheduled_messages set status = 'pending', updated_at = now()
   where status = 'processing' and locked_until < now() and attempts < 3;

  for r in
    select * from public.scheduled_messages
     where status = 'pending' and due_at <= now() and (p_ids is null or id = any (p_ids))
     order by due_at limit p_limit for update skip locked
  loop
    -- People who are not eligible are skipped. Their messages stay pending and are not sent.
    if not public.policy_allows_user(r.user_id, 'proactive') then continue; end if;

    select coalesce(ps.enabled, true) as enabled, ps.paused_until, coalesce(ps.timezone, 'UTC') as tz,
           coalesce(ps.quiet_start, '22:00'::time) as qs, coalesce(ps.quiet_end, '08:00'::time) as qe,
           coalesce(ps.max_per_day, 5) as mx, coalesce(cs.enabled, true) as cenabled
      into s
      from (select 1) x
      left join public.proactive_settings ps on ps.user_id = r.user_id
      left join public.proactive_character_settings cs on cs.user_id = r.user_id and cs.character_id = r.character_id;

    if not s.enabled or not s.cenabled or (s.paused_until is not null and s.paused_until > now()) then continue; end if;

    if r.auto_from is not null and exists (select 1 from public.scheduled_messages p where p.id = r.auto_from and p.status in ('pending','processing')) then
      continue;
    end if;

    v_end := public._pro_quiet_end(now(), s.tz, s.qs, s.qe);
    if v_end is not null then
      if r.kind = 'reminder' and r.event_at is not null and r.event_at > r.due_at and v_end > r.event_at then
        update public.scheduled_messages set status = 'expired', last_error = 'quiet_hours', updated_at = now() where id = r.id;
      else
        update public.scheduled_messages set due_at = v_end, last_error = 'moved_quiet_hours', updated_at = now() where id = r.id;
      end if;
      continue;
    end if;

    v_day := public._pro_local_day_start(now(), s.tz);
    select count(*), count(*) filter (where character_id = r.character_id) into v_user, v_char
      from public.scheduled_messages
     where user_id = r.user_id and status in ('sent','processing') and coalesce(sent_at, locked_until - interval '2 minutes', now()) >= v_day;
    if v_user >= s.mx or v_char >= 2 then
      v_next := public._pro_tomorrow_open(s.tz, s.qe);
      if r.kind = 'reminder' and r.event_at is not null and r.event_at > r.due_at and v_next > r.event_at then
        update public.scheduled_messages set status = 'expired', last_error = 'daily_limit', updated_at = now() where id = r.id;
      else
        update public.scheduled_messages set due_at = v_next, last_error = 'moved_daily_limit', updated_at = now() where id = r.id;
      end if;
      continue;
    end if;

    update public.scheduled_messages set status = 'processing', locked_until = now() + interval '2 minutes',
           attempts = attempts + 1, updated_at = now() where id = r.id;
    v_ids := v_ids || to_jsonb(r.id);
  end loop;
  return v_ids;
end $function$;

CREATE OR REPLACE FUNCTION public.scheduler_context(p_secret text, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare r record; v_char jsonb; v_user jsonb; v_msgs jsonb; v_tz text; v_meta jsonb; v_dob date; v_minor boolean := false;
begin
  if not public._pro_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  select * into r from public.scheduled_messages where id = p_id and status = 'processing';
  if not found then return null; end if;
  if not public.policy_allows_user(r.user_id, 'proactive') then return null; end if;

  select jsonb_build_object('name', c.name, 'traits', to_jsonb(c.traits), 'speaking_style', c.speaking_style,
         'temperament', c.temperament, 'backstory', c.backstory, 'behavioral_rules', to_jsonb(c.behavioral_rules),
         'is_system', coalesce(c.is_system, false))
    into v_char from public.characters c where c.id = r.character_id;
  if v_char is null or (v_char ->> 'is_system')::boolean then return null; end if;

  select coalesce(raw_user_meta_data, '{}'::jsonb) into v_meta from auth.users where id = r.user_id;
  -- The minor flag now comes from the protected age table, not from editable account metadata.
  v_minor := public.user_is_minor(r.user_id);
  v_user := jsonb_build_object('name', left(coalesce(nullif(v_meta ->> 'full_name', ''), nullif(v_meta ->> 'name', ''), ''), 40),
                               'gender', v_meta ->> 'gender', 'is_minor', v_minor);

  select coalesce(timezone, 'UTC') into v_tz from public.proactive_settings where user_id = r.user_id;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at), '[]'::jsonb) into v_msgs from (
    select role, left(content, 1500) as content, attachments, created_at
      from public.messages where session_id = r.session_id order by created_at desc limit 30
  ) m;

  return jsonb_build_object('id', r.id, 'kind', r.kind, 'event_title', r.event_title, 'event_at', r.event_at, 'due_at', r.due_at,
    'timezone', coalesce(v_tz, 'UTC'), 'character', v_char, 'user', v_user, 'messages', v_msgs);
end $function$;

CREATE OR REPLACE FUNCTION public.scheduler_deliver(p_secret text, p_id uuid, p_text text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare r record; s record; v_text text := btrim(coalesce(p_text, '')); v_msg uuid;
begin
  if not public._pro_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  select * into r from public.scheduled_messages where id = p_id for update;
  if not found or r.status <> 'processing' then return jsonb_build_object('ok', false, 'error', 'not_processing'); end if;
  if v_text = '' or char_length(v_text) > 1500 then return jsonb_build_object('ok', false, 'error', 'bad_text'); end if;
  if not public.policy_allows_user(r.user_id, 'proactive') then
    update public.scheduled_messages set status = 'pending', attempts = greatest(attempts - 1, 0), locked_until = null, updated_at = now() where id = r.id;
    return jsonb_build_object('ok', false, 'error', 'held');
  end if;

  select coalesce(ps.enabled, true) as enabled, ps.paused_until, coalesce(cs.enabled, true) as cenabled into s
    from (select 1) x
    left join public.proactive_settings ps on ps.user_id = r.user_id
    left join public.proactive_character_settings cs on cs.user_id = r.user_id and cs.character_id = r.character_id;
  if not s.enabled or not s.cenabled or (s.paused_until is not null and s.paused_until > now()) then
    update public.scheduled_messages set status = 'pending', attempts = greatest(attempts - 1, 0), locked_until = null, updated_at = now() where id = r.id;
    return jsonb_build_object('ok', false, 'error', 'held');
  end if;

  insert into public.messages (session_id, role, content, schedule_id) values (r.session_id, 'character', v_text, r.id) returning id into v_msg;
  update public.sessions set updated_at = now() where id = r.session_id;
  update public.scheduled_messages set status = 'sent', sent_at = now(), sent_message_id = v_msg, locked_until = null, updated_at = now() where id = r.id;
  return jsonb_build_object('ok', true, 'message_id', v_msg);
end $function$;

