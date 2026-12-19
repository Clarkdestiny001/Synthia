-- Minimal stand-in for the parts of Supabase the migrations depend on. TEST ONLY.
do $$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end $$;
create schema auth; create schema extensions;
create extension pgcrypto with schema extensions;
create extension "uuid-ossp" with schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb, raw_app_meta_data jsonb default '{"provider":"email"}', created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public, extensions to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;

create table public.platform_admins (user_id uuid primary key, role text, created_at timestamptz default now());
create table public.scheduler_config (id int primary key, secret_hash text, updated_at timestamptz default now());
create function public._pro_secret_ok(p_secret text) returns boolean language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select p_secret is not null and length(p_secret) >= 24 and exists (select 1 from public.scheduler_config c where c.id = 1 and c.secret_hash = encode(extensions.digest(convert_to(p_secret, 'utf8'), 'sha256'), 'hex')); $$;
create function public.is_platform_admin() returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from public.platform_admins where user_id = auth.uid()); $$;

create table public.characters (id uuid primary key default gen_random_uuid(), owner_id uuid, name text, visibility text default 'private', is_system boolean default false, traits text[], speaking_style text, temperament text, backstory text, behavioral_rules text[], avatar_url text, voice jsonb, gender text);
create table public.character_drafts (id uuid primary key default gen_random_uuid(), owner_id uuid);
create table public.sessions (id uuid primary key default gen_random_uuid(), user_id uuid, character_id uuid, created_at timestamptz default now(), updated_at timestamptz default now());
create table public.messages (id uuid primary key default gen_random_uuid(), session_id uuid, role text, content text, schedule_id uuid, attachments jsonb, created_at timestamptz default now());
create table public.character_memories (id uuid primary key default gen_random_uuid(), user_id uuid, character_id uuid);
create table public.conversation_summaries (id uuid primary key default gen_random_uuid(), user_id uuid, session_id uuid, character_id uuid);
create table public.memory_settings (user_id uuid primary key);
create table public.memory_shares (id uuid primary key default gen_random_uuid(), user_id uuid, memory_id uuid, recipient_character_id uuid);
create table public.feedback (id uuid primary key default gen_random_uuid(), user_id uuid);
create table public.reports (id uuid primary key default gen_random_uuid(), reporter_id uuid);
create table public.proactive_settings (user_id uuid primary key, enabled boolean default true, paused_until timestamptz, quiet_start time, quiet_end time, timezone text, max_per_day int, updated_at timestamptz default now());
create table public.proactive_character_settings (user_id uuid, character_id uuid, enabled boolean default true);
create table public.scheduled_messages (id uuid primary key default gen_random_uuid(), user_id uuid, character_id uuid, session_id uuid, kind text, status text, event_title text, event_at timestamptz, due_at timestamptz, idempotency_key text, attempts int default 0, locked_until timestamptz, last_error text, sent_message_id uuid, created_at timestamptz default now(), confirmed_at timestamptz, sent_at timestamptz, seen_at timestamptz, cancelled_at timestamptz, updated_at timestamptz default now(), quiet_conflict boolean, quiet_end_at timestamptz, auto_from uuid);

do $$ declare t text; begin
 foreach t in array array['characters','character_drafts','sessions','messages','character_memories','conversation_summaries','memory_settings','memory_shares','feedback','reports','proactive_settings','proactive_character_settings','scheduled_messages'] loop
  execute format('alter table public.%I enable row level security', t); end loop; end $$;

-- Same permissive policies as the live project (semantics copied from pg_policies).
create policy "select own or public characters" on public.characters for select using (owner_id = auth.uid() or visibility = 'public');
create policy "insert own characters" on public.characters for insert with check (owner_id = auth.uid());
create policy "update own characters" on public.characters for update using (owner_id = auth.uid());
create policy "delete own characters" on public.characters for delete using (owner_id = auth.uid());
create policy "drafts own" on public.character_drafts for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "own sessions only" on public.sessions for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "messages in own sessions" on public.messages for all using (exists (select 1 from public.sessions s where s.id = messages.session_id and s.user_id = auth.uid()));
create policy "own memories" on public.character_memories for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own notes" on public.conversation_summaries for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own memory settings" on public.memory_settings for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own shares" on public.memory_shares for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "feedback own" on public.feedback for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "reports own" on public.reports for select to authenticated using (reporter_id = auth.uid());
create policy "reports admin" on public.reports for select to authenticated using (is_platform_admin());
create policy "proactive own" on public.proactive_settings for select to authenticated using (user_id = auth.uid());
create policy "proactive char own" on public.proactive_character_settings for select to authenticated using (user_id = auth.uid());
create policy "schedules own" on public.scheduled_messages for select to authenticated using (user_id = auth.uid());
create table public.synthia_capabilities (key text primary key, level text, enabled boolean default true);
create table public.synthia_actions (id uuid primary key default gen_random_uuid(), user_id uuid, key text, outcome text, details jsonb, created_at timestamptz default now());
create table public.escalations (id uuid primary key default gen_random_uuid(), user_id uuid, session_id uuid, report_id uuid, summary text, reason text, priority text, recommended_action text, status text default 'open', created_at timestamptz default now());
create function public._pro_clean_title(p text) returns text language sql immutable as $$ select p $$;
create function public._pro_local_day_start(p_at timestamptz, p_tz text) returns timestamptz language sql stable as $$ select date_trunc('day', p_at) $$;
create function public._pro_quiet_end(p_at timestamptz, p_tz text, p_qs time, p_qe time) returns timestamptz language sql stable as $$ select null::timestamptz $$;
create function public._pro_tomorrow_open(p_tz text, p_qe time) returns timestamptz language sql stable as $$ select now() + interval '1 day' $$;
create function public._pro_tz_ok(p_tz text) returns boolean language sql stable as $$ select true $$;
create function public._synthia_audit(p_user uuid, p_key text, p_outcome text, p_details jsonb) returns void language sql as $$ select 1 $$;
