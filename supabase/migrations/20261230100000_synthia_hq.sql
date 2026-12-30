-- Synthia HQ: a private administrative chat between the platform owner and Synthia.
--
-- What this adds
--   1. hq_threads, hq_messages, hq_proposals : the conversation, kept apart from character chats and from
--      ordinary user memory. Nothing here is ever visible to anyone except a platform administrator.
--   2. hq_* functions : the only way to write. Each one checks is_platform_admin() from the caller's verified
--      login. Nothing the browser sends (a flag, a name, an id) is trusted for access.
--   3. hq_context() : one narrow, read only snapshot of the platform for Synthia to talk about. It returns
--      counts and short system written summaries. It never returns chat messages, report text, emails,
--      keys or secrets.
--
-- What this does NOT do
--   * It never changes accounts, characters, reports, escalations, billing, permissions or settings.
--   * Approving a proposal only records the owner's decision. It runs nothing.
--   * Nothing existing is altered or deleted.

create table if not exists public.hq_threads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'New discussion' check (char_length(title) between 1 and 120),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hq_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.hq_threads (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'synthia')),
  content text not null check (char_length(content) between 1 and 12000),
  created_at timestamptz not null default now()
);

create table if not exists public.hq_proposals (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.hq_threads (id) on delete cascade,
  message_id uuid references public.hq_messages (id) on delete set null,
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  detail text not null default '' check (char_length(detail) <= 2000),
  status text not null default 'open' check (status in ('open', 'approved', 'dismissed')),
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists hq_threads_owner_idx on public.hq_threads (owner_id, updated_at desc);
create index if not exists hq_messages_thread_idx on public.hq_messages (thread_id, created_at);
create index if not exists hq_proposals_owner_idx on public.hq_proposals (owner_id, status, created_at desc);

alter table public.hq_threads enable row level security;
alter table public.hq_messages enable row level security;
alter table public.hq_proposals enable row level security;

revoke all on public.hq_threads from anon, authenticated;
revoke all on public.hq_messages from anon, authenticated;
revoke all on public.hq_proposals from anon, authenticated;
grant select on public.hq_threads to authenticated;
grant select on public.hq_messages to authenticated;
grant select on public.hq_proposals to authenticated;

-- Read only, and only for an administrator looking at their own rows. There are no insert, update or delete
-- policies, so every write has to go through the functions below.
create policy "Owner reads own HQ threads" on public.hq_threads
  for select to authenticated using ((select public.is_platform_admin()) and owner_id = (select auth.uid()));
create policy "Owner reads own HQ messages" on public.hq_messages
  for select to authenticated using ((select public.is_platform_admin()) and owner_id = (select auth.uid()));
create policy "Owner reads own HQ proposals" on public.hq_proposals
  for select to authenticated using ((select public.is_platform_admin()) and owner_id = (select auth.uid()));

-- Start a new discussion. Old ones are never touched.
create or replace function public.hq_new_thread(p_title text default null)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare v_id uuid; v_title text := nullif(btrim(coalesce(p_title, '')), '');
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_title is not null and char_length(v_title) > 120 then v_title := left(v_title, 120); end if;
  insert into public.hq_threads (owner_id, title) values (auth.uid(), coalesce(v_title, 'New discussion')) returning id into v_id;
  return v_id;
end;
$fn$;

-- Archive hides a discussion from the main list. It deletes nothing.
create or replace function public.hq_set_archived(p_thread uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.hq_threads set archived_at = case when p_archived then now() else null end, updated_at = now()
    where id = p_thread and owner_id = auth.uid();
  if not found then raise exception 'thread_not_found' using errcode = 'P0001'; end if;
end;
$fn$;

create or replace function public.hq_rename_thread(p_thread uuid, p_title text)
returns void language plpgsql security definer set search_path = public as $fn$
declare v_title text := left(btrim(coalesce(p_title, '')), 120);
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if char_length(v_title) < 1 then raise exception 'invalid_title' using errcode = 'P0001'; end if;
  update public.hq_threads set title = v_title, updated_at = now() where id = p_thread and owner_id = auth.uid();
  if not found then raise exception 'thread_not_found' using errcode = 'P0001'; end if;
end;
$fn$;

-- Save one message. Used by the server route with the owner's own login.
create or replace function public.hq_append_message(p_thread uuid, p_role text, p_content text)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare v_id uuid; v_content text := btrim(coalesce(p_content, ''));
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_role not in ('owner', 'synthia') then raise exception 'invalid_role' using errcode = 'P0001'; end if;
  if char_length(v_content) < 1 or char_length(v_content) > 12000 then raise exception 'invalid_content' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.hq_threads where id = p_thread and owner_id = auth.uid()) then
    raise exception 'thread_not_found' using errcode = 'P0001';
  end if;
  insert into public.hq_messages (thread_id, owner_id, role, content) values (p_thread, auth.uid(), p_role, v_content) returning id into v_id;
  update public.hq_threads set updated_at = now(), archived_at = null where id = p_thread;
  return v_id;
end;
$fn$;

-- Synthia writes a recommendation. It starts as "open" and does nothing by itself.
create or replace function public.hq_add_proposal(p_thread uuid, p_message uuid, p_title text, p_detail text default '')
returns uuid language plpgsql security definer set search_path = public as $fn$
declare v_id uuid; v_title text := left(btrim(coalesce(p_title, '')), 160); v_detail text := left(btrim(coalesce(p_detail, '')), 2000);
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if char_length(v_title) < 1 then raise exception 'invalid_title' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.hq_threads where id = p_thread and owner_id = auth.uid()) then
    raise exception 'thread_not_found' using errcode = 'P0001';
  end if;
  if (select count(*) from public.hq_proposals where thread_id = p_thread and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'too_many_proposals' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.hq_proposals where thread_id = p_thread and title = v_title and status = 'open') then
    return (select id from public.hq_proposals where thread_id = p_thread and title = v_title and status = 'open' order by created_at desc limit 1);
  end if;
  insert into public.hq_proposals (thread_id, message_id, owner_id, title, detail) values (p_thread, p_message, auth.uid(), v_title, v_detail) returning id into v_id;
  return v_id;
end;
$fn$;

-- The owner's decision. This only RECORDS the decision. It never carries anything out.
create or replace function public.hq_decide_proposal(p_id uuid, p_decision text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_decision not in ('approved', 'dismissed') then raise exception 'invalid_decision' using errcode = 'P0001'; end if;
  update public.hq_proposals set status = p_decision, decision_note = nullif(left(btrim(coalesce(p_note, '')), 500), ''), decided_at = now()
    where id = p_id and owner_id = auth.uid() and status = 'open';
  if not found then raise exception 'proposal_not_open' using errcode = 'P0001'; end if;
end;
$fn$;

-- The snapshot Synthia may talk about. Counts and short system written summaries only.
-- Never returned: chat messages, report text, emails, user ids, keys, secrets, costs.
create or replace function public.hq_context()
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  r jsonb := jsonb_build_object('as_of', now());
  v jsonb;
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;

  begin
    select jsonb_build_object(
      'total', count(*),
      'last_7_days', count(*) filter (where created_at > now() - interval '7 days'),
      'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.reports group by 1) s), '{}'::jsonb),
      'by_category_last_30_days', coalesce((select jsonb_object_agg(category, n) from (select category, count(*) n from public.reports where created_at > now() - interval '30 days' group by 1) s), '{}'::jsonb)
    ) into v from public.reports;
    r := r || jsonb_build_object('reports', v);
  exception when others then r := r || jsonb_build_object('reports', null); end;

  begin
    select jsonb_build_object(
      'open', count(*) filter (where status = 'open'),
      'open_by_priority', coalesce((select jsonb_object_agg(priority, n) from (select priority, count(*) n from public.escalations where status = 'open' group by 1) s), '{}'::jsonb),
      'recent', coalesce((select jsonb_agg(x) from (
          select jsonb_build_object('ref', upper(left(id::text, 8)), 'priority', priority, 'status', status,
                 'summary', left(summary, 240), 'recommended_action', left(recommended_action, 160), 'created_at', created_at) x
          from public.escalations order by created_at desc limit 8) t), '[]'::jsonb)
    ) into v from public.escalations;
    r := r || jsonb_build_object('escalations', v);
  exception when others then r := r || jsonb_build_object('escalations', null); end;

  begin
    select jsonb_build_object(
      'investigations_last_30_days', (select count(*) from public.synthia_investigations where created_at > now() - interval '30 days'),
      'actions_by_kind_status_last_30_days', coalesce((select jsonb_object_agg(k, n) from (
          select kind || ':' || status k, count(*) n from public.safety_actions where created_at > now() - interval '30 days' group by 1) s), '{}'::jsonb),
      'active_chat_pauses', (select count(*) from public.safety_actions where kind = 'restriction' and status = 'active' and (ends_at is null or ends_at > now())),
      'waiting_for_owner_approval', (select count(*) from public.safety_actions where status = 'proposed')
    ) into v;
    r := r || jsonb_build_object('safety', v);
  exception when others then r := r || jsonb_build_object('safety', null); end;

  begin
    select jsonb_build_object(
      'capabilities', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'level', level, 'implemented', implemented, 'enabled', enabled) order by key) from public.synthia_capabilities), '[]'::jsonb),
      'actions_last_7_days', coalesce((select jsonb_object_agg(k, n) from (
          select capability_key || ':' || outcome k, count(*) n from public.synthia_actions where created_at > now() - interval '7 days' group by 1) s), '{}'::jsonb)
    ) into v;
    r := r || jsonb_build_object('synthia', v);
  exception when others then r := r || jsonb_build_object('synthia', null); end;

  begin
    select jsonb_build_object(
      'accounts_total', (select count(*) from auth.users),
      'accounts_new_last_7_days', (select count(*) from auth.users where created_at > now() - interval '7 days'),
      'characters_total', (select count(*) from public.characters),
      'chats_total', (select count(*) from public.sessions),
      'messages_last_7_days', (select count(*) from public.messages where created_at > now() - interval '7 days')
    ) into v;
    r := r || jsonb_build_object('platform', v);
  exception when others then r := r || jsonb_build_object('platform', null); end;

  begin
    select jsonb_build_object(
      'age_policy_mode', (select enforcement_mode from public.policy_settings limit 1),
      'teen_tier_enabled', (select teen_tier_enabled from public.policy_settings limit 1),
      'billing_mode', (select mode from public.billing_settings limit 1),
      'provider_calls_last_7_days', coalesce((select jsonb_object_agg(k, n) from (
          select provider || ':' || coalesce(outcome, 'unknown') k, count(*) n from public.provider_usage where created_at > now() - interval '7 days' group by 1) s), '{}'::jsonb)
    ) into v;
    r := r || jsonb_build_object('operations', v);
  exception when others then r := r || jsonb_build_object('operations', null); end;

  begin
    r := r || jsonb_build_object('open_hq_proposals', (select count(*) from public.hq_proposals where owner_id = auth.uid() and status = 'open'));
  exception when others then null; end;

  return r;
end;
$fn$;

revoke all on function public.hq_new_thread(text) from public, anon;
revoke all on function public.hq_set_archived(uuid, boolean) from public, anon;
revoke all on function public.hq_rename_thread(uuid, text) from public, anon;
revoke all on function public.hq_append_message(uuid, text, text) from public, anon;
revoke all on function public.hq_add_proposal(uuid, uuid, text, text) from public, anon;
revoke all on function public.hq_decide_proposal(uuid, text, text) from public, anon;
revoke all on function public.hq_context() from public, anon;
grant execute on function public.hq_new_thread(text) to authenticated;
grant execute on function public.hq_set_archived(uuid, boolean) to authenticated;
grant execute on function public.hq_rename_thread(uuid, text) to authenticated;
grant execute on function public.hq_append_message(uuid, text, text) to authenticated;
grant execute on function public.hq_add_proposal(uuid, uuid, text, text) to authenticated;
grant execute on function public.hq_decide_proposal(uuid, text, text) to authenticated;
grant execute on function public.hq_context() to authenticated;
