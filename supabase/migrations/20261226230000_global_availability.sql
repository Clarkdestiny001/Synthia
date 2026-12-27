-- Global availability: every country can register by default.
--
-- Product decision: Synthia is available everywhere unless a country (or region) has an explicit, documented block.
-- Before this migration a place was only registrable when its jurisdiction_policy row was status open, adult_only or
-- restricted AND approval_state = approved (which needs a legal reference). Every other place, including every country
-- that simply has no row, fell back to the DEFAULT row (status unreviewed) and was refused with blocked_region. That
-- is how an adult in Nigeria (row adult_only, approval pending) was refused at the eligibility check.
--
-- What changes:
--   1. policy_registrable(): a place is registrable unless its policy is status 'blocked'. Missing, unreviewed, pending
--      and unknown places are registrable. Approval is no longer a gate for adults.
--   2. policy_eff_rank(): unreviewed ranks like open (0). Only blocked (or a missing policy) ranks 5.
--   3. A block must carry a documented basis: status 'blocked' needs a legal_approval_ref (the reference, for example a
--      statute, a sanctions list entry or a provider term). admin_set_country_policy enforces the same.
--   4. The DEFAULT row becomes version 2 with status 'open' and the Nigeria row becomes version 2 with an accurate note.
--      Same ages, same teen flags, same parental consent flag. Only status wording and notes change.
--
-- What does NOT change (age protections stay exactly as they were):
--   - min_age 16: under 16 is blocked_age in every place.
--   - 16 and 17: blocked_age unless policy_settings.teen_tier_enabled AND the place has teen_available AND no parental
--     consent is required AND the age is at or above launch_min_age. teen_tier_enabled is still off, and cannot be turned
--     on without an approval reference. A country row with status adult_only still refuses 16 and 17 outright.
--   - Provider rules (policy_settings.provider_terms) and per place provider_restrictions are untouched. Teens only get
--     a provider whose minors_allowed is true and status confirmed.
--   - enforcement_mode is NOT changed by this migration. Date of birth and country are still required to register.
--   - Detected country: a place that is explicitly blocked is still honoured when it differs from the declared one
--     (needs_country_review), and the stricter of the two policies still applies.
--
-- No table is dropped, no user row is touched, no table is added. Safe to apply while enforcement is off, log or on.

-- 1. Registrable unless explicitly blocked
create or replace function public.policy_registrable(p public.jurisdiction_policy) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select p.id is not null and p.status <> 'blocked';
$$;

-- 2. Strictness ranking: only blocked or missing is the strictest
create or replace function public.policy_eff_rank(p public.jurisdiction_policy) returns integer
language sql immutable set search_path = pg_catalog as $$
  select case
    when p.id is null then 5
    when p.status = 'blocked' then 5
    when p.status in ('open', 'unreviewed') then 0
    when p.status = 'restricted' then 1
    else 2 end;
$$;

-- 3. An explicit block needs a documented basis
alter table public.jurisdiction_policy
  add constraint blocked_needs_documented_basis
  check (status <> 'blocked' or nullif(btrim(legal_approval_ref), '') is not null);
-- The fallback row can never be blocked, because that would block every country without its own row.
alter table public.jurisdiction_policy
  add constraint default_never_blocked
  check (scope_type <> 'default' or status <> 'blocked');

create or replace function public.admin_set_country_policy(
  p_scope_type text, p_scope_code text, p_status text, p_approval_state text, p_legal_ref text,
  p_launch_min_age integer, p_calendar_tz text, p_review_due date, p_note text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev public.jurisdiction_policy; nv integer; v_code text; v_ref text; v_launch integer; v_min integer; v_adult integer;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;

  -- Scope
  if p_scope_type is null or p_scope_type not in ('default', 'region', 'country', 'subdivision') then raise exception 'bad_scope'; end if;
  v_code := upper(btrim(p_scope_code));
  if v_code is null or v_code = '' then raise exception 'bad_scope_code'; end if;
  if p_scope_type = 'default'     and v_code <> 'DEFAULT'                         then raise exception 'bad_scope_code'; end if;
  if p_scope_type = 'country'     and v_code !~ '^[A-Z]{2}$'                      then raise exception 'bad_scope_code'; end if;
  if p_scope_type = 'subdivision' and v_code !~ '^[A-Z]{2}-[A-Z0-9]{1,3}$'        then raise exception 'bad_scope_code'; end if;
  if p_scope_type = 'region'      and v_code !~ '^[A-Z][A-Z0-9_]{1,31}$'          then raise exception 'bad_scope_code'; end if;

  -- Status and approval
  if p_status is null or p_status not in ('open', 'adult_only', 'restricted', 'blocked', 'unreviewed') then raise exception 'bad_status'; end if;
  if p_approval_state is null or p_approval_state not in ('none', 'pending', 'approved', 'withdrawn') then raise exception 'bad_approval_state'; end if;
  v_ref := nullif(btrim(p_legal_ref), '');
  if p_approval_state = 'approved' and v_ref is null then raise exception 'legal_reference_required'; end if;
  -- An explicit block must say why: a documented legal obligation, a sanctions requirement or a provider restriction.
  if p_status = 'blocked' and v_ref is null then raise exception 'block_needs_documented_basis'; end if;
  -- The DEFAULT place is the fallback for every country without its own row. It can never be blocked.
  if p_scope_type = 'default' and p_status = 'blocked' then raise exception 'default_cannot_be_blocked'; end if;
  -- An approval only makes sense for a status that lets people in. Approving "unreviewed" or "blocked" is contradictory.
  if p_approval_state = 'approved' and p_status not in ('open', 'adult_only', 'restricted') then raise exception 'approval_needs_open_status'; end if;

  -- Time zone
  if p_calendar_tz is not null and not exists (select 1 from pg_timezone_names where name = p_calendar_tz) then raise exception 'bad_timezone'; end if;

  select * into prev from public.jurisdiction_policy
   where scope_type = p_scope_type and scope_code = v_code and superseded_at is null order by version desc limit 1;

  -- Ages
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

-- 4. Policy rows. Versioned, so the old rows stay for the audit trail. Guarded, so a second run changes nothing.
do $$
declare d public.jurisdiction_policy; n public.jurisdiction_policy;
begin
  select * into d from public.jurisdiction_policy
   where scope_type = 'default' and scope_code = 'DEFAULT' and superseded_at is null and status = 'unreviewed'
   order by version desc limit 1;
  if found then
    update public.jurisdiction_policy set superseded_at = now() where id = d.id;
    insert into public.jurisdiction_policy (scope_type, scope_code, version, status, min_age, adult_age, launch_min_age, teen_available,
      parental_consent_required, required_assurance, capability_overrides, provider_restrictions, approval_state, legal_approval_ref,
      calendar_tz, review_due, note)
    values ('default', 'DEFAULT', d.version + 1, 'open', d.min_age, d.adult_age, d.launch_min_age, d.teen_available,
      d.parental_consent_required, d.required_assurance, d.capability_overrides, d.provider_restrictions, 'none', null,
      d.calendar_tz, d.review_due,
      'Fallback for every country without its own row. Open: any country can register unless it has an explicit blocked row with a documented basis. Age rules are unchanged (under 16 blocked, 16 and 17 follow the teen switches).');
    insert into public.age_audit (event, actor, reason, policy_version, details)
    values ('country_policy_changed', 'system', 'global availability', d.version + 1,
            jsonb_build_object('scope', 'default:DEFAULT', 'status', 'open', 'approval_state', 'none'));
  end if;

  select * into n from public.jurisdiction_policy
   where scope_type = 'country' and scope_code = 'NG' and superseded_at is null and status = 'adult_only' and approval_state = 'pending'
     and note like 'Nigeria launches 18+ only.%'
   order by version desc limit 1;
  if found then
    update public.jurisdiction_policy set superseded_at = now() where id = n.id;
    insert into public.jurisdiction_policy (scope_type, scope_code, version, status, min_age, adult_age, launch_min_age, teen_available,
      parental_consent_required, required_assurance, capability_overrides, provider_restrictions, approval_state, legal_approval_ref,
      calendar_tz, review_due, note)
    values ('country', 'NG', n.version + 1, n.status, n.min_age, n.adult_age, n.launch_min_age, n.teen_available,
      n.parental_consent_required, n.required_assurance, n.capability_overrides, n.provider_restrictions, n.approval_state, n.legal_approval_ref,
      n.calendar_tz, n.review_due,
      'Nigeria: adults (18+) can register. 16 to 17 year olds stay ineligible until qualified legal review confirms the requirements, including parental consent. This row is about teens only. It does not restrict adults.');
    insert into public.age_audit (event, actor, reason, policy_version, details)
    values ('country_policy_changed', 'system', 'global availability', n.version + 1,
            jsonb_build_object('scope', 'country:NG', 'status', n.status, 'approval_state', n.approval_state));
  end if;
end $$;
