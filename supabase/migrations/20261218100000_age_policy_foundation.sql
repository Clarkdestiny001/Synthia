-- Synthia age policy and jurisdiction foundation (Phase 1 and the core of Phase 2).
--
-- ADDITIVE ONLY. This file creates new tables and functions, backfills the protected age
-- table from the date of birth already saved on existing accounts, and installs the
-- registration triggers. It does not change, delete or restrict any existing table,
-- policy or function. Enforcement ships OFF (policy_settings.enforcement_mode = 'off'),
-- and the teen tier ships disabled.
--
-- Rollback: see 20261218100000_age_policy_foundation.rollback.sql (kept next to this file,
-- NOT a migration).

-- ---------------------------------------------------------------------------------------
-- 1. Settings (a single row)
-- ---------------------------------------------------------------------------------------
create table public.policy_settings (
  id boolean primary key default true check (id),
  -- off: policy is computed but never enforced. log: decisions are logged, nothing is blocked.
  -- on: enforced everywhere (API, database, sessions).
  enforcement_mode text not null default 'off' check (enforcement_mode in ('off', 'log', 'on')),
  teen_tier_enabled boolean not null default false,
  teen_approval_ref text,
  terms_version text not null default '1',
  privacy_version text not null default '1',
  -- When false, accounts that existed before this system are not asked to accept the terms again.
  require_terms_existing boolean not null default false,
  -- What each AI provider's terms allow. Nothing is "confirmed" until a human records it.
  provider_terms jsonb not null default jsonb_build_object(
    'gemini',   jsonb_build_object('adults_allowed', true, 'minors_allowed', false, 'status', 'unconfirmed'),
    'groq',     jsonb_build_object('adults_allowed', true, 'minors_allowed', false, 'status', 'unconfirmed'),
    'cartesia', jsonb_build_object('adults_allowed', true, 'minors_allowed', false, 'status', 'unconfirmed')
  ),
  updated_at timestamptz not null default now(),
  constraint teen_tier_needs_approval check (not teen_tier_enabled or teen_approval_ref is not null)
);
insert into public.policy_settings (id) values (true);

-- ---------------------------------------------------------------------------------------
-- 2. Versioned jurisdiction policies
-- ---------------------------------------------------------------------------------------
create table public.jurisdiction_policy (
  id uuid primary key default gen_random_uuid(),
  scope_type text not null check (scope_type in ('default', 'region', 'country', 'subdivision')),
  scope_code text not null,
  version integer not null default 1 check (version > 0),
  status text not null default 'unreviewed' check (status in ('open', 'adult_only', 'restricted', 'blocked', 'unreviewed')),
  min_age integer not null default 16 check (min_age between 13 and 21),
  adult_age integer not null default 18 check (adult_age between 16 and 21),
  -- The age at which people can actually get in today. Long term minimum is min_age, launch is 18+.
  launch_min_age integer not null default 18 check (launch_min_age between 13 and 21),
  teen_available boolean not null default false,
  parental_consent_required boolean not null default false,
  required_assurance text not null default 'declared' check (required_assurance in ('declared', 'estimated', 'document', 'parental')),
  -- {"adult": {"image_generation": false}, "teen": {"chat": true}} (booleans only)
  capability_overrides jsonb not null default '{}'::jsonb,
  -- {"gemini": false} switches a provider off for this place
  provider_restrictions jsonb not null default '{}'::jsonb,
  approval_state text not null default 'none' check (approval_state in ('none', 'pending', 'approved', 'withdrawn')),
  legal_approval_ref text,
  -- IANA time zone whose calendar date is used to work out age here. For a country with several
  -- zones use the westernmost one so nobody is counted as older than they are.
  calendar_tz text not null default 'UTC',
  effective_from date not null default current_date,
  review_due date,
  note text,
  created_at timestamptz not null default now(),
  superseded_at timestamptz,
  unique (scope_type, scope_code, version),
  constraint default_scope_code check (scope_type <> 'default' or scope_code = 'DEFAULT'),
  constraint approved_needs_reference check (approval_state <> 'approved' or nullif(btrim(legal_approval_ref), '') is not null),
  constraint capability_overrides_object check (jsonb_typeof(capability_overrides) = 'object'),
  constraint provider_restrictions_object check (jsonb_typeof(provider_restrictions) = 'object')
);
create index jurisdiction_policy_lookup on public.jurisdiction_policy (scope_type, scope_code, version desc) where superseded_at is null;

create table public.jurisdiction_region_member (
  region_code text not null,
  country_code text not null,
  primary key (region_code, country_code)
);

-- Initial configuration. NOTHING here is a legal approval. Every row starts unapproved.
insert into public.jurisdiction_policy (scope_type, scope_code, status, approval_state, note)
values ('default', 'DEFAULT', 'unreviewed', 'none', 'Default for every place without its own reviewed policy. Unreviewed means unavailable for new registrations.');

insert into public.jurisdiction_policy
  (scope_type, scope_code, status, approval_state, legal_approval_ref, launch_min_age, parental_consent_required, calendar_tz, note)
values
  ('country', 'NG', 'adult_only', 'pending', null, 18, true, 'Africa/Lagos',
   'Nigeria launches 18+ only. 16 to 17 year olds stay ineligible until qualified legal review confirms the requirements, including parental consent. Registration stays closed until approval_state is approved with a legal reference.');

-- ---------------------------------------------------------------------------------------
-- 3. Protected user records
-- ---------------------------------------------------------------------------------------
create table public.user_age (
  user_id uuid primary key references auth.users (id) on delete cascade,
  date_of_birth date not null check (date_of_birth between date '1900-01-01' and date '2100-01-01'),
  assurance_level text not null default 'declared' check (assurance_level in ('declared', 'estimated', 'document', 'parental')),
  assurance_method text,
  verified_at timestamptz,
  source text not null default 'registration' check (source in ('registration', 'age_gate', 'backfill_metadata', 'correction')),
  -- True for accounts that existed before this system. They are not asked to accept the terms again unless require_terms_existing is set.
  legacy boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_jurisdiction (
  user_id uuid primary key references auth.users (id) on delete cascade,
  declared_country text check (declared_country ~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$'),
  detected_country text check (detected_country ~ '^[A-Z]{2}$'),
  detection_source text,
  status text not null default 'unknown' check (status in ('unknown', 'consistent', 'discrepancy')),
  declared_at timestamptz,
  detected_at timestamptz,
  updated_at timestamptz not null default now()
);

create table public.residence_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  country text not null,
  set_at timestamptz not null default now(),
  reason text not null,
  policy_version integer
);
create index residence_history_user on public.residence_history (user_id, set_at desc);

create table public.legal_acceptances (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  document text not null check (document in ('terms', 'privacy')),
  version text not null,
  accepted_at timestamptz not null default now(),
  context text not null default 'registration',
  unique (user_id, document, version)
);

-- Appeals and correction requests. A pending request never grants access.
create table public.eligibility_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('dob_correction', 'residence_change', 'eligibility_review')),
  requested_dob date,
  requested_country text check (requested_country ~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$'),
  reason text not null check (char_length(reason) between 1 and 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  policy_version_at_decision integer,
  created_at timestamptz not null default now()
);
create index eligibility_requests_user on public.eligibility_requests (user_id, created_at desc);
create unique index eligibility_requests_one_pending on public.eligibility_requests (user_id, kind) where status = 'pending';

-- Audit of age and eligibility events. No date of birth is stored here except the before and
-- after values of an approved correction. subject_ref is a hash, so a deleted account leaves
-- only a minimal security record.
create table public.age_audit (
  id bigint generated always as identity primary key,
  user_id uuid,
  subject_ref text,
  event text not null,
  actor text not null,
  reason text,
  dob_before date,
  dob_after date,
  policy_version integer,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index age_audit_user on public.age_audit (user_id, created_at desc);

create table public.policy_decision_log (
  id bigint generated always as identity primary key,
  user_id uuid,
  context text not null,
  decision text not null,
  reason text,
  country text,
  policy_version integer,
  age_result text,
  capability_result jsonb,
  created_at timestamptz not null default now()
);
create index policy_decision_log_user on public.policy_decision_log (user_id, created_at desc);

-- Nothing here is reachable from the browser. All access goes through the functions below.
do $$
declare t text;
begin
  foreach t in array array['policy_settings', 'jurisdiction_policy', 'jurisdiction_region_member', 'user_age',
    'user_jurisdiction', 'residence_history', 'legal_acceptances', 'eligibility_requests', 'age_audit', 'policy_decision_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------
-- 4. Pure helpers
-- ---------------------------------------------------------------------------------------
create or replace function public.safe_date(p_text text) returns date
language plpgsql immutable set search_path = pg_catalog as $$
declare d date;
begin
  if p_text is null or p_text !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  d := p_text::date;
  if d < date '1900-01-01' or d > date '2100-01-01' then return null; end if;
  return d;
exception when others then return null;
end $$;

-- Whole years between a date of birth and a reference date. A 29 February birthday is reached on
-- 1 March in years that are not leap years, everywhere, so the result is always the same rule.
create or replace function public.age_on(p_dob date, p_ref date) returns integer
language sql immutable parallel safe set search_path = pg_catalog as $$
  select (extract(year from p_ref)::int - extract(year from p_dob)::int)
    - case when p_ref < make_date(
        extract(year from p_ref)::int,
        case when extract(month from p_dob) = 2 and extract(day from p_dob) = 29
                  and not (extract(year from p_ref)::int % 4 = 0 and (extract(year from p_ref)::int % 100 <> 0 or extract(year from p_ref)::int % 400 = 0))
             then 3 else extract(month from p_dob)::int end,
        case when extract(month from p_dob) = 2 and extract(day from p_dob) = 29
                  and not (extract(year from p_ref)::int % 4 = 0 and (extract(year from p_ref)::int % 100 <> 0 or extract(year from p_ref)::int % 400 = 0))
             then 1 else extract(day from p_dob)::int end
      ) then 1 else 0 end;
$$;

create or replace function public.policy_today(p_tz text) returns date
language plpgsql stable set search_path = pg_catalog as $$
begin
  return (now() at time zone coalesce(nullif(p_tz, ''), 'UTC'))::date;
exception when others then
  return (now() at time zone 'UTC')::date;
end $$;

create or replace function public.assurance_rank(p_level text) returns integer
language sql immutable set search_path = pg_catalog as $$
  select case p_level when 'declared' then 0 when 'estimated' then 1 when 'document' then 2 when 'parental' then 3 else 0 end;
$$;

create or replace function public.policy_registrable(p public.jurisdiction_policy) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select p.id is not null and p.status in ('open', 'adult_only', 'restricted') and p.approval_state = 'approved';
$$;

-- Higher = stricter. A place that cannot take registrations counts as the strictest.
create or replace function public.policy_eff_rank(p public.jurisdiction_policy) returns integer
language sql immutable set search_path = pg_catalog as $$
  select case
    when p.id is null then 5
    when not (p.status in ('open', 'adult_only', 'restricted') and p.approval_state = 'approved') then 5
    when p.status = 'open' then 0
    when p.status = 'restricted' then 1
    else 2 end;
$$;

-- The current policy for a place: subdivision, then country, then region, then default.
create or replace function public.policy_pick(p_country text) returns public.jurisdiction_policy
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r public.jurisdiction_policy; c text := upper(nullif(btrim(p_country), '')); base text;
begin
  if c is not null then
    select * into r from public.jurisdiction_policy
     where scope_type = 'subdivision' and scope_code = c and superseded_at is null and effective_from <= current_date
     order by version desc limit 1;
    if found then return r; end if;
    base := split_part(c, '-', 1);
    select * into r from public.jurisdiction_policy
     where scope_type = 'country' and scope_code = base and superseded_at is null and effective_from <= current_date
     order by version desc limit 1;
    if found then return r; end if;
    select p.* into r from public.jurisdiction_policy p
      join public.jurisdiction_region_member m on m.region_code = p.scope_code
     where p.scope_type = 'region' and m.country_code = base and p.superseded_at is null and p.effective_from <= current_date
     order by public.policy_eff_rank(p) desc, p.version desc limit 1;
    if found then return r; end if;
  end if;
  select * into r from public.jurisdiction_policy
   where scope_type = 'default' and superseded_at is null and effective_from <= current_date
   order by version desc limit 1;
  if found then return r; end if;
  return null;
end $$;

-- ---------------------------------------------------------------------------------------
-- 5. The one eligibility rule set. Everything else calls this.
-- ---------------------------------------------------------------------------------------
create or replace function public.policy_eval(
  p_dob date, p_declared text, p_detected text, p_assurance text default 'declared', p_today date default null
) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  s public.policy_settings;
  pd public.jurisdiction_policy;
  pi public.jurisdiction_policy;
  pe public.jurisdiction_policy;
  declared text := upper(nullif(btrim(p_declared), ''));
  detected text := upper(nullif(btrim(p_detected), ''));
  discrepancy boolean := false;
  today date;
  age integer;
  tier text := 'none';
  age_result text := 'unknown';
  req text := 'declared';
  decision text;
  reason text;
begin
  select * into s from public.policy_settings where id;

  if p_dob is null then
    decision := 'needs_dob'; reason := 'no_dob';
  elsif declared is null then
    decision := 'needs_country'; reason := 'no_country';
  end if;

  if decision is null then
    pd := public.policy_pick(declared);
    pe := pd;
    if pd.id is null then
      decision := 'blocked_region'; reason := 'no_policy';
    end if;
  end if;

  if decision is null then
    if detected is not null and detected <> split_part(declared, '-', 1) then
      discrepancy := true;
      pi := public.policy_pick(detected);
      if public.policy_eff_rank(pi) > public.policy_eff_rank(pd) then pe := pi; end if;
    end if;
    if not public.policy_registrable(pe) then
      if discrepancy and public.policy_registrable(pd) then
        decision := 'needs_country_review'; reason := 'country_mismatch';
      else
        decision := 'blocked_region';
        reason := case when pe.id is null then 'no_policy' when pe.status = 'blocked' then 'blocked' when pe.status = 'unreviewed' then 'unreviewed' else 'not_approved' end;
      end if;
    end if;
  end if;

  if decision is null then
    today := coalesce(p_today, public.policy_today(pe.calendar_tz));
    age := public.age_on(p_dob, today);
    if age < 0 then
      decision := 'blocked_age'; reason := 'invalid_dob';
    elsif age < pe.min_age then
      decision := 'blocked_age'; reason := 'under_min'; age_result := 'under_min';
    else
      tier := case when age >= pe.adult_age then 'adult' else 'teen' end;
      age_result := tier;
      if tier = 'teen' then
        if pe.status = 'adult_only' then decision := 'blocked_age'; reason := 'adult_only_country';
        elsif not (s.teen_tier_enabled and pe.teen_available) then decision := 'blocked_age'; reason := 'teen_disabled';
        elsif pe.parental_consent_required then decision := 'blocked_age'; reason := 'parental_consent_unavailable';
        elsif age < pe.launch_min_age then decision := 'blocked_age'; reason := 'below_launch_age';
        end if;
      elsif age < pe.launch_min_age then
        decision := 'blocked_age'; reason := 'below_launch_age';
      end if;
    end if;
  end if;

  if decision is null then
    req := case when pe.required_assurance = 'parental' and tier = 'adult' then 'declared' else pe.required_assurance end;
    if public.assurance_rank(coalesce(p_assurance, 'declared')) < public.assurance_rank(req) then
      decision := 'needs_assurance'; reason := 'assurance_' || req;
    end if;
  end if;

  if decision is null then
    decision := case when tier = 'teen' or pe.status = 'restricted' then 'allow_restricted' else 'allow' end;
    reason := 'ok';
  end if;

  return jsonb_build_object(
    'decision', decision,
    'reason', reason,
    'tier', case when decision in ('allow', 'allow_restricted') then tier else 'none' end,
    'age_result', age_result,
    'discrepancy', discrepancy,
    'required_assurance', req,
    'policy_id', pe.id,
    'policy_version', pe.version,
    'policy_status', pe.status,
    'policy_scope', case when pe.id is null then null else pe.scope_type || ':' || pe.scope_code end,
    'declared_country', declared,
    'detected_country', detected
  );
end $$;

-- ---------------------------------------------------------------------------------------
-- 6. The full resolver for a signed in person
-- ---------------------------------------------------------------------------------------
create or replace function public.policy_core(p_user uuid, p_detected text default null, p_today date default null)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  s public.policy_settings;
  ua public.user_age;
  uj public.user_jurisdiction;
  pe public.jurisdiction_policy;
  ev jsonb;
  detected text;
  decision text;
  tier text;
  caps jsonb := '{}'::jsonb;
  provs jsonb := '[]'::jsonb;
  missing jsonb := '[]'::jsonb;
  k text;
  v jsonb;
  terms_required boolean;
  terms_ok boolean;
  review boolean := false;
  allowed boolean;
  keys text[] := array['chat', 'romance', 'mature_content', 'image_generation', 'voice', 'memory', 'memory_sharing',
                       'proactive', 'purchases', 'publish_public', 'discover_public', 'adult_public_characters', 'create_characters'];
begin
  select * into s from public.policy_settings where id;
  select * into ua from public.user_age where user_id = p_user;
  select * into uj from public.user_jurisdiction where user_id = p_user;
  detected := coalesce(nullif(upper(btrim(p_detected)), ''), uj.detected_country);

  ev := public.policy_eval(ua.date_of_birth, uj.declared_country, detected, ua.assurance_level, p_today);
  decision := ev ->> 'decision';

  terms_required := ua.user_id is null or s.require_terms_existing or not coalesce(ua.legacy, false);
  terms_ok := exists (select 1 from public.legal_acceptances a where a.user_id = p_user and a.document = 'terms' and a.version = s.terms_version)
          and exists (select 1 from public.legal_acceptances a where a.user_id = p_user and a.document = 'privacy' and a.version = s.privacy_version);

  if ua.user_id is null then missing := missing || to_jsonb('dob'::text); end if;
  if uj.declared_country is null then missing := missing || to_jsonb('country'::text); end if;
  if terms_required and not terms_ok then missing := missing || to_jsonb('terms'::text); end if;

  if decision in ('allow', 'allow_restricted') and terms_required and not terms_ok then
    decision := 'needs_terms';
  end if;

  if decision in ('blocked_age', 'blocked_region', 'needs_country_review') then
    review := exists (select 1 from public.eligibility_requests r where r.user_id = p_user and r.status = 'pending');
    if review then decision := 'under_review'; end if;
  end if;

  allowed := decision in ('allow', 'allow_restricted');
  tier := case when allowed then ev ->> 'tier' else 'none' end;

  if allowed then
    select * into pe from public.jurisdiction_policy where id = (ev ->> 'policy_id')::uuid;
    foreach k in array keys loop
      caps := caps || jsonb_build_object(k, tier = 'adult');
    end loop;
    for k, v in select * from jsonb_each(coalesce(pe.capability_overrides -> tier, '{}'::jsonb)) loop
      if jsonb_typeof(v) = 'boolean' and k = any (keys) then caps := caps || jsonb_build_object(k, v); end if;
    end loop;
    for k, v in select * from jsonb_each(s.provider_terms) loop
      if (case when tier = 'adult' then coalesce((v ->> 'adults_allowed')::boolean, false)
               else coalesce((v ->> 'minors_allowed')::boolean, false) and v ->> 'status' = 'confirmed' end)
         and coalesce((pe.provider_restrictions ->> k)::boolean, true) then
        provs := provs || to_jsonb(k);
      end if;
    end loop;
  else
    foreach k in array keys loop caps := caps || jsonb_build_object(k, false); end loop;
  end if;

  return jsonb_build_object(
    'decision', decision,
    'allowed', allowed,
    'tier', tier,
    'reason', ev ->> 'reason',
    'age_result', ev ->> 'age_result',
    'mode', s.enforcement_mode,
    'enforced', s.enforcement_mode = 'on',
    'missing', missing,
    'capabilities', caps,
    'providers', provs,
    'country', jsonb_build_object(
      'declared', ev ->> 'declared_country',
      'detected', ev ->> 'detected_country',
      'discrepancy', (ev ->> 'discrepancy')::boolean,
      'status', ev ->> 'policy_status'),
    'policy_version', (ev ->> 'policy_version')::int,
    'policy_scope', ev ->> 'policy_scope',
    'review_pending', review,
    'terms_version', s.terms_version,
    'privacy_version', s.privacy_version
  );
end $$;

-- ---------------------------------------------------------------------------------------
-- 7. Decision log
-- ---------------------------------------------------------------------------------------
create or replace function public.policy_log(p_user uuid, p_context text, p_result jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.policy_decision_log (user_id, context, decision, reason, country, policy_version, age_result, capability_result)
  values (p_user, left(p_context, 60), p_result ->> 'decision', p_result ->> 'reason',
          coalesce(p_result #>> '{country,declared}', p_result ->> 'declared_country'),
          (p_result ->> 'policy_version')::int, p_result ->> 'age_result', p_result -> 'capabilities');
end $$;

-- ---------------------------------------------------------------------------------------
-- 8. Entry points
-- ---------------------------------------------------------------------------------------
-- For the app itself. Reads the policy for the signed in person. Never returns a date of birth.
create or replace function public.my_policy() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  return public.policy_core(auth.uid(), null, null);
end $$;

-- For trusted server code (the Vercel API). Needs the shared server secret. Records the country the
-- server detected, evaluates policy and logs it. Failing here must be treated as "not allowed".
create or replace function public.policy_check_server(p_secret text, p_user uuid, p_detected text default null, p_context text default 'api')
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare r jsonb; d text := upper(nullif(btrim(p_detected), '')); uj public.user_jurisdiction; last_decision text;
begin
  if not public._pro_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  if p_user is null or not exists (select 1 from auth.users where id = p_user) then raise exception 'unknown_user'; end if;
  if d is not null and d !~ '^[A-Z]{2}$' then d := null; end if;

  if d is not null then
    select * into uj from public.user_jurisdiction where user_id = p_user;
    if not found then
      insert into public.user_jurisdiction (user_id, detected_country, detection_source, detected_at, status)
      values (p_user, d, 'ip', now(), 'unknown');
    elsif uj.detected_country is distinct from d or uj.detected_at is null or uj.detected_at < now() - interval '6 hours' then
      update public.user_jurisdiction
         set detected_country = d, detection_source = 'ip', detected_at = now(), updated_at = now(),
             status = case when declared_country is null then 'unknown'
                           when split_part(declared_country, '-', 1) = d then 'consistent' else 'discrepancy' end
       where user_id = p_user;
    end if;
  end if;

  r := public.policy_core(p_user, d, null);

  select decision into last_decision from public.policy_decision_log where user_id = p_user order by id desc limit 1;
  if p_context in ('login', 'session', 'registration', 'gate') or not (r ->> 'allowed')::boolean or last_decision is distinct from r ->> 'decision' then
    perform public.policy_log(p_user, p_context, r);
  end if;
  return r;
end $$;

-- Row level security helper. True when the person may use protected data. Only blocks when mode is on.
create or replace function public.age_gate_ok() returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m text;
begin
  select enforcement_mode into m from public.policy_settings where id;
  if m is distinct from 'on' then return true; end if;
  if auth.uid() is null then return false; end if;
  return coalesce((public.policy_core(auth.uid(), null, null) ->> 'allowed')::boolean, false);
exception when others then
  return false;  -- fail closed
end $$;

-- Like age_gate_ok, and also requires one capability (for example 'proactive'). Used by the capability rules
-- that the future teen tier relies on: every capability is off for teens unless it has been explicitly enabled.
create or replace function public.age_cap_ok(p_cap text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m text; r jsonb;
begin
  select enforcement_mode into m from public.policy_settings where id;
  if m is distinct from 'on' then return true; end if;
  if auth.uid() is null then return false; end if;
  r := public.policy_core(auth.uid(), null, null);
  return coalesce((r ->> 'allowed')::boolean, false) and coalesce((r -> 'capabilities' ->> p_cap)::boolean, false);
exception when others then
  return false;  -- fail closed
end $$;

create or replace function public.assert_age_gate(p_cap text default null) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if p_cap is null then
    if not public.age_gate_ok() then raise exception 'age_policy_blocked' using errcode = 'P0001'; end if;
  elsif not public.age_cap_ok(p_cap) then
    raise exception 'age_policy_blocked' using errcode = 'P0001';
  end if;
end $$;

-- For server side jobs that act for a user without that user's session.
create or replace function public.policy_allows_user(p_user uuid, p_cap text default null) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m text; r jsonb;
begin
  select enforcement_mode into m from public.policy_settings where id;
  if m is distinct from 'on' then return true; end if;
  r := public.policy_core(p_user, null, null);
  return coalesce((r ->> 'allowed')::boolean, false)
     and (p_cap is null or coalesce((r -> 'capabilities' ->> p_cap)::boolean, false));
exception when others then
  return false;
end $$;

create or replace function public.user_is_minor(p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((public.policy_core(p_user, null, null) ->> 'age_result') in ('teen', 'under_min'), false);
$$;

-- ---------------------------------------------------------------------------------------
-- 9. Registration gate for accounts created with an email and password
-- ---------------------------------------------------------------------------------------
create or replace function public.auth_user_age_gate() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.policy_settings;
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  prov text := coalesce(new.raw_app_meta_data ->> 'provider', 'email');
  dob date; country text; ev jsonb; incomplete boolean;
begin
  -- Apple and Google accounts are created first and then sit in a pending state until the age gate is done.
  if prov <> 'email' then return new; end if;
  select * into s from public.policy_settings where id;
  if s.enforcement_mode = 'off' then return new; end if;

  dob := public.safe_date(meta ->> 'date_of_birth');
  country := upper(nullif(btrim(meta ->> 'country'), ''));
  incomplete := dob is null or country is null or country !~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$'
                or (meta ->> 'terms_version') is distinct from s.terms_version
                or (meta ->> 'privacy_version') is distinct from s.privacy_version;
  if incomplete then
    if s.enforcement_mode = 'on' then raise exception 'age_policy_incomplete' using errcode = 'P0001'; end if;
    return new;
  end if;

  ev := public.policy_eval(dob, country, null, 'declared', null);
  if ev ->> 'decision' not in ('allow', 'allow_restricted') and s.enforcement_mode = 'on' then
    raise exception 'age_policy_rejected' using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function public.auth_user_age_persist() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.policy_settings;
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  prov text := coalesce(new.raw_app_meta_data ->> 'provider', 'email');
  dob date; country text; ev jsonb;
begin
  if prov <> 'email' then return new; end if;
  select * into s from public.policy_settings where id;
  dob := public.safe_date(meta ->> 'date_of_birth');
  country := upper(nullif(btrim(meta ->> 'country'), ''));
  if dob is null or country is null or country !~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$' then return new; end if;
  ev := public.policy_eval(dob, country, null, 'declared', null);
  if ev ->> 'decision' not in ('allow', 'allow_restricted') then return new; end if;

  insert into public.user_age (user_id, date_of_birth, assurance_level, assurance_method, source)
  values (new.id, dob, 'declared', 'self_declared', 'registration') on conflict (user_id) do nothing;
  insert into public.user_jurisdiction (user_id, declared_country, declared_at, status)
  values (new.id, country, now(), 'unknown') on conflict (user_id) do nothing;
  insert into public.residence_history (user_id, country, reason, policy_version)
  values (new.id, country, 'registration', (ev ->> 'policy_version')::int);
  if (meta ->> 'terms_version') = s.terms_version and (meta ->> 'privacy_version') = s.privacy_version then
    insert into public.legal_acceptances (user_id, document, version, context)
    values (new.id, 'terms', s.terms_version, 'registration'), (new.id, 'privacy', s.privacy_version, 'registration')
    on conflict do nothing;
  end if;
  insert into public.age_audit (user_id, subject_ref, event, actor, reason, policy_version)
  values (new.id, encode(extensions.digest(new.id::text, 'sha256'), 'hex'), 'dob_submitted', 'user', 'registration', (ev ->> 'policy_version')::int);
  return new;
end $$;

drop trigger if exists age_policy_gate on auth.users;
create trigger age_policy_gate before insert on auth.users
  for each row execute function public.auth_user_age_gate();
drop trigger if exists age_policy_persist on auth.users;
create trigger age_policy_persist after insert on auth.users
  for each row execute function public.auth_user_age_persist();

-- ---------------------------------------------------------------------------------------
-- 10. Age gate for accounts that already exist (Apple, Google, and older accounts)
-- ---------------------------------------------------------------------------------------
create or replace function public.submit_age_gate_server(
  p_secret text, p_user uuid, p_dob date, p_country text, p_terms_version text, p_privacy_version text, p_detected text default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  s public.policy_settings;
  ua public.user_age;
  uj public.user_jurisdiction;
  dob date; country text; d text := upper(nullif(btrim(p_detected), '')); ev jsonb; decision text;
  had_age boolean; deletable boolean := false; res jsonb;
begin
  if not public._pro_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  if p_user is null or not exists (select 1 from auth.users where id = p_user) then raise exception 'unknown_user'; end if;
  perform pg_advisory_xact_lock(hashtextextended('age_gate:' || p_user::text, 0));
  select * into s from public.policy_settings where id;
  select * into ua from public.user_age where user_id = p_user;
  select * into uj from public.user_jurisdiction where user_id = p_user;
  had_age := ua.user_id is not null;
  if d is not null and d !~ '^[A-Z]{2}$' then d := null; end if;

  -- A saved date of birth is locked. A saved country can only change through the residence process.
  dob := coalesce(ua.date_of_birth, p_dob);
  country := coalesce(uj.declared_country, upper(nullif(btrim(p_country), '')));
  if country is not null and country !~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$' then
    return jsonb_build_object('decision', 'needs_country', 'reason', 'bad_country');
  end if;
  if dob is null then return jsonb_build_object('decision', 'needs_dob', 'reason', 'no_dob'); end if;
  if country is null then return jsonb_build_object('decision', 'needs_country', 'reason', 'no_country'); end if;
  if (p_terms_version is distinct from s.terms_version or p_privacy_version is distinct from s.privacy_version) then
    return jsonb_build_object('decision', 'needs_terms', 'reason', 'terms_version_mismatch');
  end if;

  ev := public.policy_eval(dob, country, d, 'declared', null);
  decision := ev ->> 'decision';

  if decision not in ('allow', 'allow_restricted', 'needs_assurance') then
    -- Not eligible. Nothing about the date of birth is kept. An account that was only just created, and has
    -- no data of its own, is deleted when the reason is age.
    if decision = 'blocked_age' and not had_age then
      deletable := not exists (select 1 from public.characters c where c.owner_id = p_user and coalesce(c.is_system, false) = false)
               and not exists (select 1 from public.sessions x where x.user_id = p_user);
      insert into public.age_audit (user_id, subject_ref, event, actor, reason, policy_version, details)
      values (case when deletable then null else p_user end, encode(extensions.digest(p_user::text, 'sha256'), 'hex'),
              case when deletable then 'rejected_underage_account_deleted' else 'rejected_underage_kept_existing_data' end,
              'system', ev ->> 'reason', (ev ->> 'policy_version')::int, '{}'::jsonb);
      if deletable then delete from auth.users where id = p_user; end if;
    end if;
    perform public.policy_log(case when deletable then null else p_user end, 'gate', ev);
    return ev || jsonb_build_object('deleted', deletable);
  end if;

  if not had_age then
    insert into public.user_age (user_id, date_of_birth, assurance_level, assurance_method, source)
    values (p_user, dob, 'declared', 'self_declared', 'age_gate');
    insert into public.age_audit (user_id, subject_ref, event, actor, reason, policy_version)
    values (p_user, encode(extensions.digest(p_user::text, 'sha256'), 'hex'), 'dob_submitted', 'user', 'age_gate', (ev ->> 'policy_version')::int);
  end if;
  if uj.user_id is null then
    insert into public.user_jurisdiction (user_id, declared_country, declared_at, detected_country, detection_source, detected_at, status)
    values (p_user, country, now(), d, case when d is null then null else 'ip' end, case when d is null then null else now() end,
            case when d is null then 'unknown' when split_part(country, '-', 1) = d then 'consistent' else 'discrepancy' end);
    insert into public.residence_history (user_id, country, reason, policy_version) values (p_user, country, 'age_gate', (ev ->> 'policy_version')::int);
  elsif uj.declared_country is null then
    update public.user_jurisdiction set declared_country = country, declared_at = now(), updated_at = now(),
           status = case when detected_country is null then 'unknown' when split_part(country, '-', 1) = detected_country then 'consistent' else 'discrepancy' end
     where user_id = p_user;
    insert into public.residence_history (user_id, country, reason, policy_version) values (p_user, country, 'age_gate', (ev ->> 'policy_version')::int);
  end if;
  insert into public.legal_acceptances (user_id, document, version, context)
  values (p_user, 'terms', s.terms_version, 'age_gate'), (p_user, 'privacy', s.privacy_version, 'age_gate')
  on conflict do nothing;

  res := public.policy_core(p_user, d, null);
  perform public.policy_log(p_user, 'gate', res);
  return res;
end $$;

-- Registration pre-check for the sign up form. Stores nothing about the person, only a count style log row.
create or replace function public.policy_precheck_server(p_secret text, p_dob date, p_country text, p_detected text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare ev jsonb;
begin
  if not public._pro_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  ev := public.policy_eval(p_dob, upper(nullif(btrim(p_country), '')), upper(nullif(btrim(p_detected), '')), 'declared', null);
  insert into public.policy_decision_log (user_id, context, decision, reason, country, policy_version, age_result)
  values (null, 'precheck', ev ->> 'decision', ev ->> 'reason', ev ->> 'declared_country', (ev ->> 'policy_version')::int, ev ->> 'age_result');
  return (ev - 'policy_id' - 'age_result') || jsonb_build_object('enforced', (select enforcement_mode = 'on' from public.policy_settings where id));
end $$;

-- Removes accounts that signed in with Apple or Google and never finished the age gate.
create or replace function public.purge_stale_pending_accounts(p_secret text, p_older_than interval default interval '7 days')
returns integer
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare n integer := 0; u record;
begin
  if not public._pro_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  for u in
    select a.id from auth.users a
     where a.created_at < now() - p_older_than
       and coalesce(a.raw_app_meta_data ->> 'provider', 'email') <> 'email'
       and not exists (select 1 from public.user_age x where x.user_id = a.id)
       and not exists (select 1 from public.characters c where c.owner_id = a.id and coalesce(c.is_system, false) = false)
       and not exists (select 1 from public.sessions x where x.user_id = a.id)
  loop
    insert into public.age_audit (user_id, subject_ref, event, actor, reason)
    values (null, encode(extensions.digest(u.id::text, 'sha256'), 'hex'), 'pending_account_purged', 'system', 'age gate never completed');
    delete from auth.users where id = u.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Keeps the decision log to a defined retention period.
create or replace function public.purge_policy_logs(p_secret text, p_older_than interval default interval '180 days')
returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  if not public._pro_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  delete from public.policy_decision_log where created_at < now() - p_older_than;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------------------------------
-- 11. Appeals, corrections and country changes (people ask, admins decide)
-- ---------------------------------------------------------------------------------------
create or replace function public.submit_eligibility_request(p_kind text, p_requested_dob date, p_requested_country text, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); new_id uuid; c text := upper(nullif(btrim(p_requested_country), ''));
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_kind not in ('dob_correction', 'residence_change', 'eligibility_review') then raise exception 'bad_kind'; end if;
  if p_kind = 'dob_correction' and public.safe_date(p_requested_dob::text) is null then raise exception 'bad_dob'; end if;
  if p_kind = 'residence_change' and (c is null or c !~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$') then raise exception 'bad_country'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'reason_required'; end if;
  if (select count(*) from public.eligibility_requests r where r.user_id = uid and r.created_at > now() - interval '1 day') >= 5 then
    raise exception 'too_many_requests';
  end if;
  insert into public.eligibility_requests (user_id, kind, requested_dob, requested_country, reason)
  values (uid, p_kind, case when p_kind = 'dob_correction' then p_requested_dob end, case when p_kind = 'residence_change' then c end, left(btrim(p_reason), 1000))
  on conflict (user_id, kind) where status = 'pending' do nothing
  returning eligibility_requests.id into new_id;
  insert into public.age_audit (user_id, subject_ref, event, actor, reason)
  values (uid, null, p_kind || '_requested', 'user', left(btrim(p_reason), 200));
  return jsonb_build_object('ok', true, 'created', new_id is not null);
end $$;

create or replace function public.admin_decide_eligibility_request(p_id uuid, p_decision text, p_note text)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare r public.eligibility_requests; ua public.user_age; pol public.jurisdiction_policy; before_dob date;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'bad_decision'; end if;
  select * into r from public.eligibility_requests where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  -- The policy that applies to this person: the country they ask to move to, otherwise their registered country.
  pol := public.policy_pick(coalesce(r.requested_country, (select j.declared_country from public.user_jurisdiction j where j.user_id = r.user_id)));

  if p_decision = 'approved' then
    if r.kind = 'dob_correction' then
      select * into ua from public.user_age where user_id = r.user_id;
      before_dob := ua.date_of_birth;
      if ua.user_id is null then
        insert into public.user_age (user_id, date_of_birth, assurance_level, assurance_method, source)
        values (r.user_id, r.requested_dob, 'declared', 'reviewed_correction', 'correction');
      else
        update public.user_age set date_of_birth = r.requested_dob, source = 'correction', updated_at = now(), assurance_method = 'reviewed_correction'
         where user_id = r.user_id;
      end if;
      insert into public.age_audit (user_id, subject_ref, event, actor, reason, dob_before, dob_after, policy_version)
      values (r.user_id, encode(extensions.digest(r.user_id::text, 'sha256'), 'hex'), 'dob_correction_approved', 'admin:' || auth.uid()::text, p_note, before_dob, r.requested_dob, pol.version);
    elsif r.kind = 'residence_change' then
      insert into public.user_jurisdiction (user_id, declared_country, declared_at, status)
      values (r.user_id, r.requested_country, now(), 'unknown')
      on conflict (user_id) do update set declared_country = excluded.declared_country, declared_at = now(), updated_at = now(),
        status = case when public.user_jurisdiction.detected_country is null then 'unknown'
                      when split_part(excluded.declared_country, '-', 1) = public.user_jurisdiction.detected_country then 'consistent' else 'discrepancy' end;
      insert into public.residence_history (user_id, country, reason, policy_version) values (r.user_id, r.requested_country, 'approved_request', pol.version);
      insert into public.age_audit (user_id, subject_ref, event, actor, reason, policy_version)
      values (r.user_id, encode(extensions.digest(r.user_id::text, 'sha256'), 'hex'), 'residence_change_approved', 'admin:' || auth.uid()::text, p_note, pol.version);
    else
      insert into public.age_audit (user_id, subject_ref, event, actor, reason)
      values (r.user_id, encode(extensions.digest(r.user_id::text, 'sha256'), 'hex'), 'eligibility_review_approved', 'admin:' || auth.uid()::text, p_note);
    end if;
  else
    insert into public.age_audit (user_id, subject_ref, event, actor, reason)
    values (r.user_id, encode(extensions.digest(r.user_id::text, 'sha256'), 'hex'), r.kind || '_rejected', 'admin:' || auth.uid()::text, p_note);
  end if;

  update public.eligibility_requests
     set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = left(p_note, 1000),
         policy_version_at_decision = pol.version
   where id = p_id;
  -- Eligibility is recalculated by the resolver on the next request. An approval never opens access by itself.
  return jsonb_build_object('ok', true, 'recalculated', public.policy_core(r.user_id, null, null) ->> 'decision');
end $$;

-- ---------------------------------------------------------------------------------------
-- 12. Admin controls for the country list and the switches
-- ---------------------------------------------------------------------------------------
create or replace function public.admin_set_country_policy(
  p_scope_type text, p_scope_code text, p_status text, p_approval_state text, p_legal_ref text,
  p_launch_min_age integer, p_calendar_tz text, p_review_due date, p_note text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare prev public.jurisdiction_policy; nv integer;
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_scope_type not in ('default', 'region', 'country', 'subdivision') then raise exception 'bad_scope'; end if;
  if p_approval_state = 'approved' and nullif(btrim(p_legal_ref), '') is null then raise exception 'legal_reference_required'; end if;
  select * into prev from public.jurisdiction_policy
   where scope_type = p_scope_type and scope_code = upper(p_scope_code) and superseded_at is null order by version desc limit 1;
  nv := coalesce(prev.version, 0) + 1;
  update public.jurisdiction_policy set superseded_at = now() where id = prev.id;
  insert into public.jurisdiction_policy (scope_type, scope_code, version, status, min_age, adult_age, launch_min_age, teen_available,
    parental_consent_required, required_assurance, capability_overrides, provider_restrictions, approval_state, legal_approval_ref,
    calendar_tz, review_due, note)
  values (p_scope_type, upper(p_scope_code), nv, p_status, coalesce(prev.min_age, 16), coalesce(prev.adult_age, 18),
    coalesce(p_launch_min_age, prev.launch_min_age, 18), false, coalesce(prev.parental_consent_required, false),
    coalesce(prev.required_assurance, 'declared'), coalesce(prev.capability_overrides, '{}'::jsonb), coalesce(prev.provider_restrictions, '{}'::jsonb),
    p_approval_state, nullif(btrim(p_legal_ref), ''), coalesce(p_calendar_tz, prev.calendar_tz, 'UTC'), p_review_due, p_note);
  insert into public.age_audit (event, actor, reason, policy_version, details)
  values ('country_policy_changed', 'admin:' || auth.uid()::text, p_note, nv,
          jsonb_build_object('scope', p_scope_type || ':' || upper(p_scope_code), 'status', p_status, 'approval_state', p_approval_state));
  return jsonb_build_object('ok', true, 'version', nv);
end $$;

create or replace function public.admin_set_enforcement_mode(p_mode text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if p_mode not in ('off', 'log', 'on') then raise exception 'bad_mode'; end if;
  update public.policy_settings set enforcement_mode = p_mode, updated_at = now() where id;
  insert into public.age_audit (event, actor, reason) values ('enforcement_mode_changed', 'admin:' || auth.uid()::text, p_mode);
  return jsonb_build_object('ok', true, 'mode', p_mode);
end $$;

-- ---------------------------------------------------------------------------------------
-- 13. Who may call what
-- ---------------------------------------------------------------------------------------
revoke all on function
  public.policy_pick(text), public.policy_eval(date, text, text, text, date), public.policy_core(uuid, text, date),
  public.policy_log(uuid, text, jsonb), public.policy_allows_user(uuid, text), public.user_is_minor(uuid),
  public.auth_user_age_gate(), public.auth_user_age_persist()
  from public, anon, authenticated;

-- Secret protected server entry points. The shared server secret is checked inside each function.
revoke all on function
  public.policy_check_server(text, uuid, text, text), public.submit_age_gate_server(text, uuid, date, text, text, text, text),
  public.policy_precheck_server(text, date, text, text), public.purge_stale_pending_accounts(text, interval), public.purge_policy_logs(text, interval)
  from public;
grant execute on function
  public.policy_check_server(text, uuid, text, text), public.submit_age_gate_server(text, uuid, date, text, text, text, text),
  public.policy_precheck_server(text, date, text, text), public.purge_stale_pending_accounts(text, interval), public.purge_policy_logs(text, interval)
  to anon, authenticated;

-- Signed in people. my_policy never returns a date of birth.
revoke all on function public.my_policy(), public.age_gate_ok(), public.age_cap_ok(text), public.assert_age_gate(text),
  public.submit_eligibility_request(text, date, text, text) from public, anon;
grant execute on function public.my_policy(), public.age_gate_ok(), public.age_cap_ok(text), public.assert_age_gate(text),
  public.submit_eligibility_request(text, date, text, text) to authenticated;

-- Admin only (checked inside against platform_admins).
revoke all on function public.admin_decide_eligibility_request(uuid, text, text),
  public.admin_set_country_policy(text, text, text, text, text, integer, text, date, text),
  public.admin_set_enforcement_mode(text) from public, anon;
grant execute on function public.admin_decide_eligibility_request(uuid, text, text),
  public.admin_set_country_policy(text, text, text, text, text, integer, text, date, text),
  public.admin_set_enforcement_mode(text) to authenticated;

-- The row level security helper is called by policies for the roles below.
grant execute on function public.age_gate_ok() to anon;
grant execute on function public.age_cap_ok(text) to anon;

-- ---------------------------------------------------------------------------------------
-- 14. Backfill from the date of birth already saved on existing accounts
-- ---------------------------------------------------------------------------------------
-- Declared by the person long ago, never independently checked. It stays "declared" with no verified_at.
insert into public.user_age (user_id, date_of_birth, assurance_level, assurance_method, verified_at, source, legacy)
select u.id, public.safe_date(u.raw_user_meta_data ->> 'date_of_birth'), 'declared', 'legacy_metadata', null, 'backfill_metadata', true
  from auth.users u
 where public.safe_date(u.raw_user_meta_data ->> 'date_of_birth') is not null
on conflict (user_id) do nothing;

insert into public.age_audit (user_id, subject_ref, event, actor, reason)
select a.user_id, encode(extensions.digest(a.user_id::text, 'sha256'), 'hex'), 'dob_backfilled', 'system', 'copied from account metadata, assurance stays declared'
  from public.user_age a where a.source = 'backfill_metadata';
