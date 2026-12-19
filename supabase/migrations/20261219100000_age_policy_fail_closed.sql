-- Age policy: fail closed when the policy settings are missing or unusable, proactive capability for mark_seen,
-- and strict validation in the admin functions.
-- Only replaces function bodies. Changes no table, policy row, country approval, provider setting or enforcement_mode.

create or replace function public.policy_mode() returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m text;
begin
  select enforcement_mode into strict m from public.policy_settings where id;
  if m is null or m not in ('off', 'log', 'on') then return null; end if;
  return m;
exception when others then
  return null;  -- no row, several rows, or any other problem: unusable configuration
end $$;
revoke all on function public.policy_mode() from public, anon, authenticated;

create or replace function public.age_gate_ok() returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m text;
begin
  m := public.policy_mode();
  if m is null then return false; end if;
  if m <> 'on' then return true; end if;
  if auth.uid() is null then return false; end if;
  return coalesce((public.policy_core(auth.uid(), null, null) ->> 'allowed')::boolean, false);
exception when others then
  return false;
end $$;

create or replace function public.age_cap_ok(p_cap text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m text; r jsonb;
begin
  m := public.policy_mode();
  if m is null then return false; end if;
  if m <> 'on' then return true; end if;
  if auth.uid() is null then return false; end if;
  r := public.policy_core(auth.uid(), null, null);
  return coalesce((r ->> 'allowed')::boolean, false) and coalesce((r -> 'capabilities' ->> p_cap)::boolean, false);
exception when others then
  return false;
end $$;

create or replace function public.policy_allows_user(p_user uuid, p_cap text default null) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m text; r jsonb;
begin
  m := public.policy_mode();
  if m is null then return false; end if;
  if m <> 'on' then return true; end if;
  r := public.policy_core(p_user, null, null);
  return coalesce((r ->> 'allowed')::boolean, false)
     and (p_cap is null or coalesce((r -> 'capabilities' ->> p_cap)::boolean, false));
exception when others then
  return false;
end $$;

create or replace function public.admin_set_enforcement_mode(p_mode text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare n bigint;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_mode is null or p_mode not in ('off', 'log', 'on') then raise exception 'bad_mode'; end if;
  update public.policy_settings set enforcement_mode = p_mode, updated_at = now() where id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'policy_settings_not_updated' using detail = n || ' rows were updated, exactly 1 is required'; end if;
  insert into public.age_audit (event, actor, reason) values ('enforcement_mode_changed', 'admin:' || auth.uid()::text, p_mode);
  return jsonb_build_object('ok', true, 'mode', p_mode);
end $$;

create or replace function public.proactive_mark_seen(p_session_id uuid)
 returns void
 language sql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
  update public.scheduled_messages set seen_at = now()
   where user_id = auth.uid() and public.age_cap_ok('proactive') and session_id = p_session_id and status = 'sent' and seen_at is null;
$function$;

create or replace function public.admin_set_country_policy(
  p_scope_type text, p_scope_code text, p_status text, p_approval_state text, p_legal_ref text,
  p_launch_min_age integer, p_calendar_tz text, p_review_due date, p_note text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev public.jurisdiction_policy; nv integer; v_code text; v_ref text; v_launch integer; v_min integer; v_adult integer;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;

  if p_scope_type is null or p_scope_type not in ('default', 'region', 'country', 'subdivision') then raise exception 'bad_scope'; end if;
  v_code := upper(btrim(p_scope_code));
  if v_code is null or v_code = '' then raise exception 'bad_scope_code'; end if;
  if p_scope_type = 'default'     and v_code <> 'DEFAULT'                  then raise exception 'bad_scope_code'; end if;
  if p_scope_type = 'country'     and v_code !~ '^[A-Z]{2}$'               then raise exception 'bad_scope_code'; end if;
  if p_scope_type = 'subdivision' and v_code !~ '^[A-Z]{2}-[A-Z0-9]{1,3}$' then raise exception 'bad_scope_code'; end if;
  if p_scope_type = 'region'      and v_code !~ '^[A-Z][A-Z0-9_]{1,31}$'   then raise exception 'bad_scope_code'; end if;

  if p_status is null or p_status not in ('open', 'adult_only', 'restricted', 'blocked', 'unreviewed') then raise exception 'bad_status'; end if;
  if p_approval_state is null or p_approval_state not in ('none', 'pending', 'approved', 'withdrawn') then raise exception 'bad_approval_state'; end if;
  v_ref := nullif(btrim(p_legal_ref), '');
  if p_approval_state = 'approved' and v_ref is null then raise exception 'legal_reference_required'; end if;
  if p_approval_state = 'approved' and p_status not in ('open', 'adult_only', 'restricted') then raise exception 'approval_needs_open_status'; end if;

  if p_calendar_tz is not null and not exists (select 1 from pg_timezone_names where name = p_calendar_tz) then raise exception 'bad_timezone'; end if;

  select * into prev from public.jurisdiction_policy
   where scope_type = p_scope_type and scope_code = v_code and superseded_at is null order by version desc limit 1;

  v_min := coalesce(prev.min_age, 16);
  v_adult := coalesce(prev.adult_age, 18);
  v_launch := coalesce(p_launch_min_age, prev.launch_min_age, 18);
  if v_launch < 13 or v_launch > 21 then raise exception 'bad_launch_min_age'; end if;
  if v_launch < v_min then raise exception 'launch_age_below_minimum_age'; end if;
  if p_status = 'adult_only' and v_launch < v_adult then raise exception 'adult_only_needs_adult_launch_age'; end if;

  nv := coalesce(prev.version, 0) + 1;
  update public.jurisdiction_policy set superseded_at = now() where id = prev.id;
  insert into public.jurisdiction_policy (scope_type, scope_code, version, status, min_age, adult_age, launch_min_age, teen_available,
    parental_consent_required, required_assurance, capability_overrides, provider_restrictions, approval_state, legal_approval_ref,
    calendar_tz, review_due, note)
  values (p_scope_type, v_code, nv, p_status, v_min, v_adult,
    v_launch, false, coalesce(prev.parental_consent_required, false),
    coalesce(prev.required_assurance, 'declared'), coalesce(prev.capability_overrides, '{}'::jsonb), coalesce(prev.provider_restrictions, '{}'::jsonb),
    p_approval_state, v_ref, coalesce(p_calendar_tz, prev.calendar_tz, 'UTC'), p_review_due, p_note);
  insert into public.age_audit (event, actor, reason, policy_version, details)
  values ('country_policy_changed', 'admin:' || auth.uid()::text, p_note, nv,
          jsonb_build_object('scope', p_scope_type || ':' || v_code, 'status', p_status, 'approval_state', p_approval_state));
  return jsonb_build_object('ok', true, 'version', nv);
end $$;