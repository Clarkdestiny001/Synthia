-- Platform knowledge history for Synthia HQ.
--
-- What this adds
--   platform_versions : one row per PRODUCTION version of the application that Synthia HQ has seen running.
--   hq_record_platform_version : the only way to write a row. Platform owner only.
--   hq_platform_history        : reads the most recent rows. Platform owner only.
--
-- How a version gets recorded
--   The running production code reports its own commit and the version of its feature registry. A preview,
--   development or failed build never reaches production, and the database itself refuses any environment other
--   than "production" and any commit that is not a full 40 character hash. Commit messages are never stored or read.
--
-- What this does NOT do
--   * It never changes accounts, characters, conversations, reports, escalations or any setting.
--   * Synthia cannot write here. Only the verified owner's own login can, through the HQ route.
--   * Existing HQ conversations and recommendations are untouched.

create table if not exists public.platform_versions (
  id uuid primary key default gen_random_uuid(),
  commit_sha text not null check (commit_sha ~ '^[0-9a-f]{40}$'),
  registry_version text not null check (registry_version ~ '^[A-Za-z0-9._-]{1,40}$'),
  registry_hash text not null check (registry_hash ~ '^[0-9a-f]{1,32}$'),
  environment text not null default 'production' check (environment = 'production'),
  feature_snapshot jsonb not null default '{}'::jsonb check (jsonb_typeof(feature_snapshot) = 'object' and pg_column_size(feature_snapshot) < 20000),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (commit_sha, registry_hash)
);

create index if not exists platform_versions_seen_idx on public.platform_versions (first_seen_at desc);

alter table public.platform_versions enable row level security;
revoke all on public.platform_versions from anon, authenticated;
grant select on public.platform_versions to authenticated;

create policy "Owner reads platform versions" on public.platform_versions
  for select to authenticated using ((select public.is_platform_admin()));

create or replace function public.hq_record_platform_version(
  p_commit text,
  p_registry_version text,
  p_registry_hash text,
  p_environment text,
  p_snapshot jsonb
)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare v_id uuid; v_new boolean := false;
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_environment is distinct from 'production' then raise exception 'not_production' using errcode = 'P0001'; end if;
  if p_commit is null or p_commit !~ '^[0-9a-f]{40}$' then raise exception 'invalid_commit' using errcode = 'P0001'; end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' then raise exception 'invalid_snapshot' using errcode = 'P0001'; end if;

  insert into public.platform_versions (commit_sha, registry_version, registry_hash, environment, feature_snapshot)
    values (p_commit, p_registry_version, p_registry_hash, 'production', p_snapshot)
    on conflict (commit_sha, registry_hash) do nothing
    returning id into v_id;
  if v_id is not null then
    v_new := true;
  else
    update public.platform_versions set last_seen_at = now() where commit_sha = p_commit and registry_hash = p_registry_hash returning id into v_id;
  end if;
  return jsonb_build_object('recorded', true, 'is_new', v_new, 'id', v_id);
end;
$fn$;

create or replace function public.hq_platform_history(p_limit integer default 5)
returns setof public.platform_versions language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query select * from public.platform_versions order by first_seen_at desc limit greatest(1, least(coalesce(p_limit, 5), 20));
end;
$fn$;

revoke all on function public.hq_record_platform_version(text, text, text, text, jsonb) from public, anon;
revoke all on function public.hq_platform_history(integer) from public, anon;
grant execute on function public.hq_record_platform_version(text, text, text, text, jsonb) to authenticated;
grant execute on function public.hq_platform_history(integer) to authenticated;
