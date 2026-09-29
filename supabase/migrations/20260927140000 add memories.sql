-- Persistent Character Memory: additive migration, no changes to any
-- existing table. Reuses set_updated_at() from the init migration.

-- ---------------------------------------------------------------------------
-- Table: memories
-- ---------------------------------------------------------------------------
-- Scoped to a specific user+character relationship (not the character
-- globally) — a memory learned by user A talking to a character must never
-- be visible to user B talking to the same character. Deliberately has no
-- session_id: memory is meant to persist across sessions, not be tied to one.
create table memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  character_id uuid not null references characters(id) on delete cascade,

  content text not null,
  memory_type text not null default 'fact'
    check (memory_type in ('fact', 'preference', 'event', 'relationship', 'other')),
  importance smallint not null default 3 check (importance between 1 and 5),
  confidence real not null default 0.8 check (confidence >= 0 and confidence <= 1),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_memories_user_id on memories(user_id);
create index idx_memories_character_id on memories(character_id);
create index idx_memories_user_character on memories(user_id, character_id);

create trigger trg_memories_updated_at
  before update on memories
  for each row
  execute function set_updated_at();

alter table memories enable row level security;

-- Same shape as the "own sessions only" policy on `sessions` — memories
-- have no public/private visibility concept, so one policy covers all
-- operations rather than the four-policy split `characters` needs.
create policy "own memories only"
  on memories for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
