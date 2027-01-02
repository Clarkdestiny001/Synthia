-- Close the character hard delete loophole.
--
-- The earlier policy characters_no_delete_with_chats only stopped a hard delete when the character had chats. A character
-- with memories, memory shares or proactive settings but no chats could still be deleted through the API, and those
-- records cascade away with it. Reports and escalations would also lose their link to it (set null).
--
-- This adds one trigger. A character row can only be deleted when its owner account is already gone, which is exactly
-- what happens when a whole account is deleted (delete_my_account removes the auth.users row and the database cascades
-- to that person's characters). Every other delete is refused, whoever asks: a signed in user, the service role, or
-- a database session. Characters are removed with retire_character instead.
--
-- The exception is not a flag and takes no input from the caller. It is a fact the database can check for itself:
-- the owner row no longer exists. Nobody can make that true for someone else's character, and nobody can make it true
-- for their own without deleting their own account. A character with no owner (owner_id is null) is never deletable.
--
-- Nothing is dropped or rewritten. The existing policy stays in place as a second layer.

create or replace function public._characters_block_hard_delete()
returns trigger language plpgsql security definer set search_path = public, auth, pg_temp as $fn$
begin
  if old.owner_id is not null and not exists (select 1 from auth.users where id = old.owner_id) then
    return old;
  end if;
  raise exception 'character_delete_blocked' using errcode = 'P0001';
end
$fn$;

revoke all on function public._characters_block_hard_delete() from public, anon, authenticated;

drop trigger if exists characters_block_hard_delete on public.characters;
create trigger characters_block_hard_delete before delete on public.characters
  for each row execute function public._characters_block_hard_delete();
