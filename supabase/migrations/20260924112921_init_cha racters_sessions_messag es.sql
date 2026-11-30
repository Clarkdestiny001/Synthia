-- Milestone 1 / Step 1: core schema for characters, sessions, messages
-- Depends only on Supabase's built-in auth.users — no custom auth tables.

-- ---------------------------------------------------------------------------
-- Reusable trigger function: keep updated_at current on row updates
-- ---------------------------------------------------------------------------
create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Table: characters
-- ---------------------------------------------------------------------------
create table characters (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,

  name text not null,
  avatar_url text,
  visibility text not null default 'private' check (visibility in ('private', 'public')),

  traits text[] not null default '{}',
  speaking_style text,
  temperament text,
  backstory text,
  behavioral_rules text[] not null default '{}',

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_characters_owner_id on characters(owner_id);
create index idx_characters_visibility on characters(visibility) where visibility = 'public';

create trigger trg_characters_updated_at
  before update on characters
  for each row
  execute function set_updated_at();

alter table characters enable row level security;

create policy "select own or public characters"
  on characters for select
  using (owner_id = auth.uid() or visibility = 'public');

create policy "insert own characters"
  on characters for insert
  with check (owner_id = auth.uid());

create policy "update own characters"
  on characters for update
  using (owner_id = auth.uid());

create policy "delete own characters"
  on characters for delete
  using (owner_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Table: sessions
-- ---------------------------------------------------------------------------
create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  character_id uuid not null references characters(id) on delete cascade,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_sessions_user_id on sessions(user_id);
create index idx_sessions_character_id on sessions(character_id);

create trigger trg_sessions_updated_at
  before update on sessions
  for each row
  execute function set_updated_at();

alter table sessions enable row level security;

create policy "own sessions only"
  on sessions for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Table: messages (immutable — no updated_at, no update trigger)
-- ---------------------------------------------------------------------------
create table messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id) on delete cascade,

  role text not null check (role in ('user', 'character')),
  content text not null,

  created_at timestamptz not null default now()
);

create index idx_messages_session_id on messages(session_id);
create index idx_messages_session_created on messages(session_id, created_at);

alter table messages enable row level security;

create policy "messages in own sessions"
  on messages for all
  using (
    exists (
      select 1 from sessions
      where sessions.id = messages.session_id
      and sessions.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from sessions
      where sessions.id = messages.session_id
      and sessions.user_id = auth.uid()
    )
  );
