-- Synthia billing foundation, Phase 1.
--
-- Schema, security and accounting primitives only. There is no payment provider, no checkout, no pricing, no usage
-- allowance numbers and no integration with the chat, image, voice or memory routes in this migration.
--
-- Rules this file follows:
--  * Billing mode is off, shadow or enforce. It starts as OFF. Anything missing, NULL or invalid is treated as OFF,
--    and an unconfigured allowance is never treated as unlimited.
--  * Billing decisions come AFTER age, country and provider policy. Every reservation asks policy_allows_user first.
--    A plan can never grant a capability that policy refuses.
--  * Nothing here stores prompts, messages, generated content or any other conversation text.
--  * Browsers can not write any billing table. Server work goes through functions that check a BILLING secret which
--    is separate from SCHEDULER_SECRET. Until that secret is configured, every server function refuses.
--  * Plan information is never read from user_metadata or from anything the browser sends.
--  * The existing age policy migrations and settings are not touched. No existing table is altered.

-- ---------------------------------------------------------------------------------------
-- 1. Central settings and the billing secret
-- ---------------------------------------------------------------------------------------
create table public.billing_settings (
  id boolean primary key default true check (id),
  mode text not null default 'off' check (mode in ('off', 'shadow', 'enforce')),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.billing_settings (id, mode) values (true, 'off');

-- Only a hash of the billing secret is stored. The row does not exist until someone sets it, which keeps every
-- secret guarded function closed.
create table public.billing_secret_config (
  id integer primary key check (id = 1),
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------
-- 2. Features, plans, plan versions and allowances
-- ---------------------------------------------------------------------------------------
create table public.billing_features (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label text not null,
  -- How this feature is counted (messages, images, characters, ...). NULL means not decided yet.
  unit text check (unit is null or unit ~ '^[a-z][a-z0-9_]{1,30}$'),
  -- The age policy capability that must also allow the person. Billing never replaces it.
  policy_capability text not null check (policy_capability ~ '^[a-z][a-z0-9_]{1,40}$'),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.billing_features (key, label, unit, policy_capability) values
  ('chat', 'Chat', null, 'chat'),
  ('image_generation', 'Image generation', null, 'image_generation'),
  ('voice', 'Voice', null, 'voice'),
  ('web_search', 'Web search', null, 'chat');

create table public.billing_plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  name text not null,
  status text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index billing_plans_one_default on public.billing_plans (is_default) where is_default;

create table public.billing_plan_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.billing_plans (id),
  version integer not null check (version >= 1),
  -- Monthly only for now. Annual billing is deferred and needs its own migration.
  billing_interval text not null check (billing_interval in ('none', 'month')),
  status text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  -- Price and currency stay NULL (not configured) until a real decision exists. Both or neither.
  price_minor bigint check (price_minor is null or price_minor >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  provider_price_ref text,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  retired_at timestamptz,
  unique (plan_id, version),
  check ((price_minor is null) = (currency is null))
);

create table public.billing_plan_allowances (
  plan_version_id uuid not null references public.billing_plan_versions (id),
  feature_key text not null references public.billing_features (key),
  -- NULL means not configured. It is never read as unlimited.
  amount_per_period bigint check (amount_per_period is null or amount_per_period >= 0),
  primary key (plan_version_id, feature_key)
);

-- ---------------------------------------------------------------------------------------
-- 3. Subscriptions
-- ---------------------------------------------------------------------------------------
create table public.billing_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_version_id uuid not null references public.billing_plan_versions (id),
  status text not null check (status in ('active', 'trialing', 'past_due', 'canceled', 'expired')),
  provider text check (provider is null or provider ~ '^[a-z0-9_-]{2,32}$'),
  provider_customer_ref text,
  provider_subscription_ref text,
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  cancel_at_period_end boolean not null default false,
  grace_until timestamptz,
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (current_period_end > current_period_start)
);
create unique index billing_subscriptions_one_live on public.billing_subscriptions (user_id)
  where status in ('active', 'trialing', 'past_due');
create unique index billing_subscriptions_provider_ref on public.billing_subscriptions (provider, provider_subscription_ref)
  where provider_subscription_ref is not null;
create index billing_subscriptions_plan_version on public.billing_subscriptions (plan_version_id);

-- ---------------------------------------------------------------------------------------
-- 4. Usage: period counters, operations (reservations) and the append-only ledger
--    user_id here has no foreign key on purpose: deleting an account must never be blocked by, or silently
--    rewrite, the audit trail. A later privacy task can anonymise these rows.
-- ---------------------------------------------------------------------------------------
create table public.usage_periods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  feature_key text not null references public.billing_features (key),
  plan_version_id uuid not null references public.billing_plan_versions (id),
  period_kind text not null check (period_kind in ('billing', 'calendar_month')),
  period_start timestamptz not null,
  period_end timestamptz not null,
  -- Allowance copied from the plan version when the period starts. NULL means not configured.
  granted bigint check (granted is null or granted >= 0),
  reserved bigint not null default 0 check (reserved >= 0),
  consumed bigint not null default 0 check (consumed >= 0),
  -- Shadow mode records here. It never touches reserved or consumed.
  shadow_units bigint not null default 0 check (shadow_units >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, feature_key, period_start),
  check (period_end > period_start),
  check (granted is null or reserved + consumed <= granted)
);
create index usage_periods_plan_version on public.usage_periods (plan_version_id);

create table public.usage_operations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  feature_key text not null references public.billing_features (key),
  period_id uuid not null references public.usage_periods (id),
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
  mode text not null check (mode in ('shadow', 'enforce')),
  state text not null default 'reserved' check (state in ('reserved', 'settled', 'released', 'expired')),
  reserved_units bigint not null check (reserved_units >= 1),
  settled_units bigint check (settled_units is null or settled_units >= 0),
  close_reason text check (close_reason is null or close_reason ~ '^[a-z_]{2,30}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  closed_at timestamptz,
  unique (user_id, idempotency_key),
  check (settled_units is null or settled_units <= reserved_units)
);
create index usage_operations_open on public.usage_operations (expires_at) where state = 'reserved';
create index usage_operations_period on public.usage_operations (period_id);

create table public.usage_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  period_id uuid not null references public.usage_periods (id),
  operation_id uuid references public.usage_operations (id),
  feature_key text not null references public.billing_features (key),
  kind text not null check (kind in ('reserve', 'settle', 'release', 'expire', 'shadow', 'adjust')),
  units bigint not null check (units >= 0),
  reserved_after bigint not null,
  consumed_after bigint not null,
  note text check (note is null or length(note) <= 120),
  created_at timestamptz not null default now()
);
create index usage_ledger_user_time on public.usage_ledger (user_id, created_at);
create index usage_ledger_operation on public.usage_ledger (operation_id);

-- ---------------------------------------------------------------------------------------
-- 5. Provider cost tracking. Separate from customer usage. Prices are never assumed.
-- ---------------------------------------------------------------------------------------
create table public.provider_models (
  provider text not null check (provider ~ '^[a-z0-9_-]{2,32}$'),
  model text not null check (model ~ '^[A-Za-z0-9._/:-]{1,80}$'),
  kind text not null check (kind in ('chat', 'image', 'voice', 'search')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  primary key (provider, model)
);
-- Model identifiers that the code already uses as defaults. No prices.
insert into public.provider_models (provider, model, kind) values
  ('groq', 'openai/gpt-oss-120b', 'chat'),
  ('groq', 'openai/gpt-oss-20b', 'chat'),
  ('groq', 'llama-3.1-8b-instant', 'chat'),
  ('cartesia', 'sonic-3.6', 'voice');

create table public.provider_cost_rates (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  model text not null,
  unit text not null check (unit in ('input_token', 'output_token', 'request', 'character', 'image', 'second', 'search_query')),
  micro_usd_per_unit numeric(20, 6) not null check (micro_usd_per_unit >= 0),
  -- estimated: from a public price list or our own guess. confirmed: matches what the provider actually billed.
  confidence text not null check (confidence in ('estimated', 'confirmed')),
  source_note text check (source_note is null or length(source_note) <= 200),
  effective_from timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (provider, model) references public.provider_models (provider, model),
  unique (provider, model, unit, effective_from)
);

create table public.provider_usage (
  id bigint generated always as identity primary key,
  -- customer: caused by a person's request and tied to a usage operation.
  -- internal: Synthia's own operating cost (memory extraction, proactive check-ins, maintenance). Never touches allowances.
  origin text not null check (origin in ('customer', 'internal')),
  operating_category text check (operating_category is null or operating_category in ('memory_extraction', 'proactive_checkin', 'maintenance', 'other')),
  operation_id uuid references public.usage_operations (id),
  user_id uuid,
  provider text not null check (provider ~ '^[a-z0-9_-]{2,32}$'),
  model text not null check (model ~ '^[A-Za-z0-9._/:-]{1,80}$'),
  quantities jsonb not null default '{}'::jsonb,
  http_status integer check (http_status is null or http_status between 100 and 599),
  outcome text not null check (outcome in ('ok', 'failed', 'blocked', 'timeout')),
  cost_micro_usd numeric(20, 6) check (cost_micro_usd is null or cost_micro_usd >= 0),
  -- unpriced: no rate was known. estimated: computed from an estimated or confirmed rate. confirmed: checked by an admin against a provider invoice.
  cost_status text not null default 'unpriced' check (cost_status in ('unpriced', 'estimated', 'confirmed')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  check (
    (origin = 'customer' and operation_id is not null and user_id is not null and operating_category is null)
    or (origin = 'internal' and operation_id is null and user_id is null and operating_category is not null)
  ),
  check ((cost_status = 'unpriced') = (cost_micro_usd is null))
);
create index provider_usage_time on public.provider_usage (created_at);
create index provider_usage_operation on public.provider_usage (operation_id);

create table public.provider_budgets (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider ~ '^[a-z0-9_-]{2,32}$'),
  period_kind text not null check (period_kind in ('day', 'month')),
  -- NULL means no limit configured. A budget can only be enabled with a limit.
  limit_micro_usd numeric(20, 6) check (limit_micro_usd is null or limit_micro_usd >= 0),
  enabled boolean not null default false,
  spent_micro_usd numeric(20, 6) not null default 0 check (spent_micro_usd >= 0),
  window_start date not null default ((now() at time zone 'utc')::date),
  tripped boolean not null default false,
  tripped_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (provider, period_kind),
  check (not enabled or limit_micro_usd is not null)
);

create table public.billing_admin_audit (
  id bigint generated always as identity primary key,
  admin_id uuid,
  action text not null check (action ~ '^[a-z_]{2,60}$'),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------
-- 6. Seed plans. No price, no currency, no allowance amounts.
-- ---------------------------------------------------------------------------------------
do $$
declare v_free uuid; v_prem uuid; v_free_v uuid; v_prem_v uuid;
begin
  insert into public.billing_plans (key, name, status, is_default) values ('free', 'Free', 'active', true) returning id into v_free;
  insert into public.billing_plans (key, name, status, is_default) values ('premium', 'Premium', 'draft', false) returning id into v_prem;
  insert into public.billing_plan_versions (plan_id, version, billing_interval, status, published_at)
    values (v_free, 1, 'none', 'published', now()) returning id into v_free_v;
  insert into public.billing_plan_versions (plan_id, version, billing_interval, status)
    values (v_prem, 1, 'month', 'draft') returning id into v_prem_v;
  insert into public.billing_plan_allowances (plan_version_id, feature_key, amount_per_period)
    select v, f.key, null from (values (v_free_v), (v_prem_v)) as t(v) cross join public.billing_features f;
end $$;

-- ---------------------------------------------------------------------------------------
-- 7. Guards: append only tables, immutable plan versions, purchasable plans only
-- ---------------------------------------------------------------------------------------
create function public._billing_append_only() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'append_only' using errcode = '42501';
end $$;

create trigger usage_ledger_no_change before update or delete on public.usage_ledger
  for each row execute function public._billing_append_only();
create trigger usage_ledger_no_truncate before truncate on public.usage_ledger
  for each statement execute function public._billing_append_only();
create trigger billing_admin_audit_no_change before update or delete on public.billing_admin_audit
  for each row execute function public._billing_append_only();
create trigger billing_admin_audit_no_truncate before truncate on public.billing_admin_audit
  for each statement execute function public._billing_append_only();

create function public._billing_version_referenced(p_version uuid) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from public.billing_subscriptions where plan_version_id = p_version)
      or exists (select 1 from public.usage_periods where plan_version_id = p_version);
$$;

-- A published or referenced version never changes. Only draft versions can be edited, and a published version can
-- only move to retired. Publishing a priced plan needs a price and a currency.
create function public._billing_version_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' or public._billing_version_referenced(old.id) then
      raise exception 'plan_version_immutable' using errcode = '42501';
    end if;
    return old;
  end if;
  if old.status = 'draft' and not public._billing_version_referenced(old.id) then
    if new.status = 'published' and new.billing_interval <> 'none' and new.price_minor is null then
      raise exception 'price_not_configured' using errcode = '23514';
    end if;
    if new.status = 'retired' then raise exception 'plan_version_immutable' using errcode = '42501'; end if;
    if new.status = 'published' then new.published_at := coalesce(new.published_at, now()); end if;
    return new;
  end if;
  if old.status = 'published' and new.status = 'retired'
     and (new.id, new.plan_id, new.version, new.billing_interval, new.price_minor, new.currency, new.provider_price_ref, new.created_at, new.published_at)
         is not distinct from
         (old.id, old.plan_id, old.version, old.billing_interval, old.price_minor, old.currency, old.provider_price_ref, old.created_at, old.published_at) then
    new.retired_at := coalesce(new.retired_at, now());
    return new;
  end if;
  raise exception 'plan_version_immutable' using errcode = '42501';
end $$;
create trigger billing_plan_versions_guard before update or delete on public.billing_plan_versions
  for each row execute function public._billing_version_guard();

-- Allowances can change only while their version has not been used by any subscription or usage record,
-- and never once it is retired.
create function public._billing_allowance_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare v uuid; s text;
begin
  v := case when tg_op = 'DELETE' then old.plan_version_id else new.plan_version_id end;
  if tg_op = 'UPDATE' and new.plan_version_id <> old.plan_version_id then
    raise exception 'plan_version_immutable' using errcode = '42501';
  end if;
  select status into s from public.billing_plan_versions where id = v;
  if s is null or s = 'retired' or public._billing_version_referenced(v) then
    raise exception 'plan_version_immutable' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger billing_plan_allowances_guard before insert or update or delete on public.billing_plan_allowances
  for each row execute function public._billing_allowance_guard();

-- Only a published version of an active plan can be bought or held. A draft plan (Premium today) never can.
create function public._billing_subscription_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare vs text; ps text;
begin
  if tg_op = 'UPDATE' and new.plan_version_id = old.plan_version_id and new.status = old.status then
    new.updated_at := now();
    return new;
  end if;
  if new.status in ('active', 'trialing', 'past_due') then
    select v.status, p.status into vs, ps
      from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where v.id = new.plan_version_id;
    if vs is distinct from 'published' or ps is distinct from 'active' then
      raise exception 'plan_not_purchasable' using errcode = '23514';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger billing_subscriptions_guard before insert or update on public.billing_subscriptions
  for each row execute function public._billing_subscription_guard();

-- Provider cost rows are facts. Only the cost fields can move forward, and only to confirmed.
create function public._billing_provider_usage_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then raise exception 'append_only' using errcode = '42501'; end if;
  if new.cost_status = 'confirmed' and old.cost_status <> 'confirmed'
     and (new.id, new.origin, new.operating_category, new.operation_id, new.user_id, new.provider, new.model, new.quantities, new.http_status, new.outcome, new.created_at)
         is not distinct from
         (old.id, old.origin, old.operating_category, old.operation_id, old.user_id, old.provider, old.model, old.quantities, old.http_status, old.outcome, old.created_at) then
    return new;
  end if;
  raise exception 'append_only' using errcode = '42501';
end $$;
create trigger provider_usage_guard before update or delete on public.provider_usage
  for each row execute function public._billing_provider_usage_guard();

-- ---------------------------------------------------------------------------------------
-- 8. Internal helpers. Nobody but the function owner can call these.
-- ---------------------------------------------------------------------------------------
create function public._billing_secret_ok(p_secret text) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select p_secret is not null and length(p_secret) >= 32 and exists (
    select 1 from public.billing_secret_config c
    where c.id = 1 and c.secret_hash = encode(extensions.digest(convert_to(p_secret, 'utf8'), 'sha256'), 'hex'));
$$;

-- The one place that decides the mode. Missing row, NULL or any unexpected value means off.
create function public.billing_mode() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select case when mode in ('shadow', 'enforce') then mode else 'off' end from public.billing_settings where id), 'off');
$$;

-- Which plan version applies to this person right now, and which usage period it belongs to.
-- Reads only the database. A live subscription wins, otherwise the default plan's newest published version.
create function public._billing_resolve(p_user uuid, p_at timestamptz,
  out version_id uuid, out plan_key text, out period_kind text, out period_start timestamptz, out period_end timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.billing_subscriptions; m timestamptz;
begin
  select * into s from public.billing_subscriptions
   where user_id = p_user and current_period_start <= p_at
     and ((status in ('active', 'trialing') and current_period_end > p_at)
       or (status = 'past_due' and grace_until is not null and grace_until > p_at))
   order by current_period_end desc limit 1;
  if found then
    select pl.key into plan_key from public.billing_plan_versions v join public.billing_plans pl on pl.id = v.plan_id where v.id = s.plan_version_id;
    version_id := s.plan_version_id; period_kind := 'billing';
    period_start := s.current_period_start; period_end := greatest(s.current_period_end, coalesce(s.grace_until, s.current_period_end));
    return;
  end if;
  select v.id, pl.key into version_id, plan_key
    from public.billing_plan_versions v join public.billing_plans pl on pl.id = v.plan_id
   where pl.is_default and pl.status = 'active' and v.status = 'published'
   order by v.version desc limit 1;
  if version_id is null then return; end if;
  m := date_trunc('month', p_at at time zone 'utc') at time zone 'utc';
  period_kind := 'calendar_month'; period_start := m; period_end := m + interval '1 month';
end $$;

create function public._billing_audit(p_action text, p_detail jsonb) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.billing_admin_audit (admin_id, action, detail) values (auth.uid(), p_action, coalesce(p_detail, '{}'::jsonb));
$$;

create function public._billing_admin_only() returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
end $$;

-- A repeated key returns what already happened. A key reused for something different is refused.
create function public._usage_replay(p_op public.usage_operations, p_feature text, p_units bigint) returns jsonb
language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p_op.feature_key <> p_feature or p_op.reserved_units <> p_units then
    return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict');
  end if;
  if p_op.state in ('reserved', 'settled') then
    return jsonb_build_object('ok', true, 'replay', true, 'tracked', true, 'mode', p_op.mode, 'operation_id', p_op.id, 'state', p_op.state);
  end if;
  return jsonb_build_object('ok', false, 'reason', 'operation_closed', 'state', p_op.state);
end $$;

-- ---------------------------------------------------------------------------------------
-- 9. Server functions (billing secret required)
-- ---------------------------------------------------------------------------------------

-- Where billing stands for this person and feature. Read only. Policy is asked first.
create function public.billing_entitlement(p_secret text, p_user uuid, p_feature text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare f public.billing_features; r record; a bigint; p public.usage_periods; ok boolean;
begin
  if not public._billing_secret_ok(p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_user is null or p_feature is null then raise exception 'invalid_argument' using errcode = '22023'; end if;
  select * into f from public.billing_features where key = p_feature and enabled;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_feature'); end if;
  ok := public.policy_allows_user(p_user, f.policy_capability);
  select * into r from public._billing_resolve(p_user, now());
  if r.version_id is not null then
    select amount_per_period into a from public.billing_plan_allowances where plan_version_id = r.version_id and feature_key = p_feature;
    select * into p from public.usage_periods where user_id = p_user and feature_key = p_feature and period_start = r.period_start;
  end if;
  return jsonb_build_object(
    'ok', true, 'mode', public.billing_mode(), 'policy_allowed', ok, 'plan', r.plan_key, 'plan_version_id', r.version_id,
    'unit', f.unit, 'allowance', a, 'used', case when p.id is null then 0 else p.consumed + p.reserved end,
    'remaining', case when a is null then null else greatest(a - coalesce(p.consumed + p.reserved, 0), 0) end,
    'resets_at', r.period_end);
end $$;

-- Hold allowance before an expensive operation. Policy first, then billing.
-- off: nothing is written and the request is never blocked by billing.
-- shadow: the operation is recorded, nothing is held, nothing is blocked.
-- enforce: the allowance is held atomically, or the request is refused.
create function public.usage_reserve(p_secret text, p_user uuid, p_feature text, p_units bigint, p_key text, p_ttl_seconds integer default 120)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_mode text; f public.billing_features; r record; v_alloc bigint; v_period public.usage_periods;
  v_op public.usage_operations; v_new uuid; v_row public.usage_periods;
begin
  if not public._billing_secret_ok(p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_user is null or p_feature is null or p_units is null or p_key is null or p_ttl_seconds is null then
    raise exception 'invalid_argument' using errcode = '22023';
  end if;
  if p_units < 1 or p_units > 1000000 or p_ttl_seconds < 10 or p_ttl_seconds > 900 or p_key !~ '^[A-Za-z0-9_.:-]{8,128}$' then
    raise exception 'invalid_argument' using errcode = '22023';
  end if;

  select * into f from public.billing_features where key = p_feature and enabled;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_feature'); end if;

  -- Age, country and provider policy always come first. A plan can not override this.
  if not public.policy_allows_user(p_user, f.policy_capability) then
    return jsonb_build_object('ok', false, 'reason', 'policy_restricted');
  end if;

  v_mode := public.billing_mode();
  if v_mode = 'off' then return jsonb_build_object('ok', true, 'mode', 'off', 'tracked', false); end if;

  select * into v_op from public.usage_operations where user_id = p_user and idempotency_key = p_key;
  if found then return public._usage_replay(v_op, p_feature, p_units); end if;

  select * into r from public._billing_resolve(p_user, now());
  if r.version_id is null then
    if v_mode = 'shadow' then return jsonb_build_object('ok', true, 'mode', 'shadow', 'tracked', false, 'reason', 'no_plan'); end if;
    return jsonb_build_object('ok', false, 'reason', 'no_plan');
  end if;
  select amount_per_period into v_alloc from public.billing_plan_allowances where plan_version_id = r.version_id and feature_key = p_feature;

  insert into public.usage_periods (user_id, feature_key, plan_version_id, period_kind, period_start, period_end, granted)
    values (p_user, p_feature, r.version_id, r.period_kind, r.period_start, r.period_end, v_alloc)
    on conflict (user_id, feature_key, period_start) do nothing;
  select * into v_period from public.usage_periods where user_id = p_user and feature_key = p_feature and period_start = r.period_start;
  -- A period opened before the allowance was configured can adopt it, but only while nothing is held or used.
  if v_period.granted is null and v_alloc is not null and v_period.reserved = 0 and v_period.consumed = 0 then
    update public.usage_periods set granted = v_alloc, plan_version_id = r.version_id where id = v_period.id returning * into v_period;
  end if;

  insert into public.usage_operations (user_id, feature_key, period_id, idempotency_key, mode, state, reserved_units, expires_at)
    values (p_user, p_feature, v_period.id, p_key, v_mode, 'reserved', p_units, now() + make_interval(secs => p_ttl_seconds))
    on conflict (user_id, idempotency_key) do nothing returning id into v_new;
  if v_new is null then
    select * into v_op from public.usage_operations where user_id = p_user and idempotency_key = p_key;
    return public._usage_replay(v_op, p_feature, p_units);
  end if;

  if v_mode = 'shadow' then
    return jsonb_build_object('ok', true, 'mode', 'shadow', 'tracked', true, 'operation_id', v_new);
  end if;

  -- enforce. An unconfigured allowance refuses. It is never treated as unlimited.
  if v_period.granted is null then
    delete from public.usage_operations where id = v_new;
    return jsonb_build_object('ok', false, 'reason', 'allowance_unconfigured');
  end if;
  update public.usage_periods set reserved = reserved + p_units
   where id = v_period.id and granted is not null and reserved + consumed + p_units <= granted
   returning * into v_row;
  if not found then
    delete from public.usage_operations where id = v_new;
    select * into v_row from public.usage_periods where id = v_period.id;
    return jsonb_build_object('ok', false, 'reason', 'allowance_exceeded', 'remaining', greatest(v_row.granted - v_row.reserved - v_row.consumed, 0), 'resets_at', v_row.period_end);
  end if;
  insert into public.usage_ledger (user_id, period_id, operation_id, feature_key, kind, units, reserved_after, consumed_after)
    values (p_user, v_row.id, v_new, p_feature, 'reserve', p_units, v_row.reserved, v_row.consumed);
  return jsonb_build_object('ok', true, 'mode', 'enforce', 'tracked', true, 'operation_id', v_new,
    'remaining', v_row.granted - v_row.reserved - v_row.consumed, 'resets_at', v_row.period_end);
end $$;

-- The operation succeeded. Charge what was really used, never more than was held.
create function public.usage_settle(p_secret text, p_operation uuid, p_actual_units bigint default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.usage_operations; v_actual bigint; v_row public.usage_periods;
begin
  if not public._billing_secret_ok(p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_operation is null then raise exception 'invalid_argument' using errcode = '22023'; end if;
  select * into o from public.usage_operations where id = p_operation for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_operation'); end if;
  if o.state = 'settled' then return jsonb_build_object('ok', true, 'replay', true, 'settled_units', o.settled_units); end if;
  if o.state <> 'reserved' then return jsonb_build_object('ok', false, 'reason', 'operation_closed', 'state', o.state); end if;
  v_actual := coalesce(p_actual_units, o.reserved_units);
  if v_actual < 0 or v_actual > o.reserved_units then raise exception 'invalid_argument' using errcode = '22023'; end if;

  perform 1 from public.usage_periods where id = o.period_id for update;
  if o.mode = 'enforce' then
    update public.usage_periods set reserved = reserved - o.reserved_units, consumed = consumed + v_actual where id = o.period_id returning * into v_row;
    insert into public.usage_ledger (user_id, period_id, operation_id, feature_key, kind, units, reserved_after, consumed_after)
      values (o.user_id, o.period_id, o.id, o.feature_key, 'settle', v_actual, v_row.reserved, v_row.consumed);
    if v_actual < o.reserved_units then
      insert into public.usage_ledger (user_id, period_id, operation_id, feature_key, kind, units, reserved_after, consumed_after, note)
        values (o.user_id, o.period_id, o.id, o.feature_key, 'release', o.reserved_units - v_actual, v_row.reserved, v_row.consumed, 'unused part of the hold');
    end if;
  else
    update public.usage_periods set shadow_units = shadow_units + v_actual where id = o.period_id returning * into v_row;
    insert into public.usage_ledger (user_id, period_id, operation_id, feature_key, kind, units, reserved_after, consumed_after)
      values (o.user_id, o.period_id, o.id, o.feature_key, 'shadow', v_actual, v_row.reserved, v_row.consumed);
  end if;
  update public.usage_operations set state = 'settled', settled_units = v_actual, closed_at = now() where id = o.id;
  return jsonb_build_object('ok', true, 'settled_units', v_actual, 'mode', o.mode);
end $$;

-- The operation failed. Give the held allowance back. Failed work is never charged.
create function public.usage_release(p_secret text, p_operation uuid, p_reason text default 'failed') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.usage_operations; v_row public.usage_periods;
begin
  if not public._billing_secret_ok(p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_operation is null or p_reason is null or p_reason !~ '^[a-z_]{2,30}$' then raise exception 'invalid_argument' using errcode = '22023'; end if;
  select * into o from public.usage_operations where id = p_operation for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_operation'); end if;
  if o.state = 'released' then return jsonb_build_object('ok', true, 'replay', true); end if;
  if o.state = 'settled' then return jsonb_build_object('ok', false, 'reason', 'already_settled'); end if;
  if o.state = 'expired' then return jsonb_build_object('ok', false, 'reason', 'operation_closed', 'state', 'expired'); end if;

  perform 1 from public.usage_periods where id = o.period_id for update;
  if o.mode = 'enforce' then
    update public.usage_periods set reserved = reserved - o.reserved_units where id = o.period_id returning * into v_row;
    insert into public.usage_ledger (user_id, period_id, operation_id, feature_key, kind, units, reserved_after, consumed_after, note)
      values (o.user_id, o.period_id, o.id, o.feature_key, 'release', o.reserved_units, v_row.reserved, v_row.consumed, p_reason);
  end if;
  update public.usage_operations set state = 'released', close_reason = p_reason, closed_at = now() where id = o.id;
  return jsonb_build_object('ok', true);
end $$;

-- Cleanup for holds that were never settled or released (for example a server that was stopped mid request).
-- Nothing calls this on a schedule yet.
create function public.usage_expire_stale(p_secret text, p_limit integer default 200) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.usage_operations; n integer := 0; v_row public.usage_periods;
begin
  if not public._billing_secret_ok(p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 1000 then raise exception 'invalid_argument' using errcode = '22023'; end if;
  for o in select * from public.usage_operations where state = 'reserved' and expires_at < now()
           order by expires_at limit p_limit for update skip locked
  loop
    perform 1 from public.usage_periods where id = o.period_id for update;
    if o.mode = 'enforce' then
      update public.usage_periods set reserved = reserved - o.reserved_units where id = o.period_id returning * into v_row;
      insert into public.usage_ledger (user_id, period_id, operation_id, feature_key, kind, units, reserved_after, consumed_after, note)
        values (o.user_id, o.period_id, o.id, o.feature_key, 'expire', o.reserved_units, v_row.reserved, v_row.consumed, 'hold expired');
    end if;
    update public.usage_operations set state = 'expired', close_reason = 'expired', closed_at = now() where id = o.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Record what a provider call used. Customer rows belong to a usage operation. Internal rows are Synthia's own
-- operating cost and never touch allowances or the ledger. Off mode records nothing.
create function public.provider_usage_record(p_secret text, p_origin text, p_category text, p_operation uuid, p_provider text,
  p_model text, p_quantities jsonb, p_http_status integer, p_outcome text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_mode text; v_user uuid; k text; v numeric; v_rate numeric; v_cost numeric := 0; v_priced boolean := true; v_any boolean := false;
  v_id bigint; b public.provider_budgets; v_win date;
begin
  if not public._billing_secret_ok(p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_origin not in ('customer', 'internal') or p_provider is null or p_provider !~ '^[a-z0-9_-]{2,32}$'
     or p_model is null or p_model !~ '^[A-Za-z0-9._/:-]{1,80}$' or p_outcome not in ('ok', 'failed', 'blocked', 'timeout')
     or (p_http_status is not null and p_http_status not between 100 and 599)
     or p_quantities is null or jsonb_typeof(p_quantities) <> 'object' then
    raise exception 'invalid_argument' using errcode = '22023';
  end if;
  if p_origin = 'customer' and (p_operation is null or p_category is not null) then raise exception 'invalid_argument' using errcode = '22023'; end if;
  if p_origin = 'internal' and (p_operation is not null or p_category is null or p_category not in ('memory_extraction', 'proactive_checkin', 'maintenance', 'other')) then
    raise exception 'invalid_argument' using errcode = '22023';
  end if;
  for k, v in select key, case when jsonb_typeof(value) = 'number' then (value #>> '{}')::numeric else null end from jsonb_each(p_quantities) loop
    if k not in ('input_token', 'output_token', 'request', 'character', 'image', 'second', 'search_query') or v is null or v < 0 or v > 1000000000000 then
      raise exception 'invalid_argument' using errcode = '22023';
    end if;
  end loop;

  v_mode := public.billing_mode();
  if v_mode = 'off' then return jsonb_build_object('ok', true, 'tracked', false); end if;

  if p_origin = 'customer' then
    select user_id into v_user from public.usage_operations where id = p_operation;
    if not found then return jsonb_build_object('ok', false, 'reason', 'unknown_operation'); end if;
  end if;

  -- Cost comes from the newest rate in force for each counted unit. No rate means unpriced. Nothing is guessed.
  for k, v in select key, (value #>> '{}')::numeric from jsonb_each(p_quantities) where (value #>> '{}')::numeric > 0 loop
    select micro_usd_per_unit into v_rate from public.provider_cost_rates
     where provider = p_provider and model = p_model and unit = k and effective_from <= now()
     order by effective_from desc limit 1;
    if v_rate is null then v_priced := false; else v_cost := v_cost + v * v_rate; v_any := true; end if;
  end loop;
  if not (v_priced and v_any) then v_cost := null; end if;

  insert into public.provider_usage (origin, operating_category, operation_id, user_id, provider, model, quantities, http_status, outcome, cost_micro_usd, cost_status)
    values (p_origin, p_category, p_operation, v_user, p_provider, p_model, p_quantities, p_http_status, p_outcome, v_cost,
            case when v_cost is null then 'unpriced' else 'estimated' end)
    returning id into v_id;

  -- Budgets: spend is always counted. A budget only trips when it is enabled and has a limit.
  if v_cost is not null then
    for b in select * from public.provider_budgets where provider = p_provider for update loop
      v_win := case when b.period_kind = 'day' then (now() at time zone 'utc')::date else date_trunc('month', now() at time zone 'utc')::date end;
      if b.window_start < v_win then
        update public.provider_budgets set spent_micro_usd = 0, tripped = false, tripped_at = null, window_start = v_win, updated_at = now() where id = b.id;
        b.spent_micro_usd := 0;
      end if;
      update public.provider_budgets set spent_micro_usd = b.spent_micro_usd + v_cost, updated_at = now(),
             tripped = (b.enabled and b.limit_micro_usd is not null and b.spent_micro_usd + v_cost >= b.limit_micro_usd),
             tripped_at = case when b.enabled and b.limit_micro_usd is not null and b.spent_micro_usd + v_cost >= b.limit_micro_usd then coalesce(b.tripped_at, now()) else null end
       where id = b.id;
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'tracked', true, 'id', v_id, 'priced', v_cost is not null);
end $$;

-- Is this provider inside its budget? Only enforce mode can say no. Shadow reports but never blocks.
create function public.provider_budget_check(p_secret text, p_provider text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_mode text; v_tripped boolean;
begin
  if not public._billing_secret_ok(p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_provider is null or p_provider !~ '^[a-z0-9_-]{2,32}$' then raise exception 'invalid_argument' using errcode = '22023'; end if;
  v_mode := public.billing_mode();
  if v_mode = 'off' then return jsonb_build_object('allowed', true, 'mode', 'off'); end if;
  select coalesce(bool_or(
      tripped and enabled and limit_micro_usd is not null
      and window_start >= case when period_kind = 'day' then (now() at time zone 'utc')::date else date_trunc('month', now() at time zone 'utc')::date end), false)
    into v_tripped from public.provider_budgets where provider = p_provider;
  return jsonb_build_object('allowed', not (v_mode = 'enforce' and v_tripped), 'mode', v_mode, 'tripped', v_tripped);
end $$;

-- Used later by the payment webhook. Only a published version of an active plan can be assigned.
create function public.billing_assign_subscription(p_secret text, p_user uuid, p_plan_version uuid, p_provider text,
  p_provider_customer_ref text, p_provider_subscription_ref text, p_period_start timestamptz, p_period_end timestamptz) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not public._billing_secret_ok(p_secret) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_user is null or p_plan_version is null or p_period_start is null or p_period_end is null or p_period_end <= p_period_start
     or (p_provider is not null and p_provider !~ '^[a-z0-9_-]{2,32}$') then
    raise exception 'invalid_argument' using errcode = '22023';
  end if;
  insert into public.billing_subscriptions (user_id, plan_version_id, status, provider, provider_customer_ref, provider_subscription_ref, current_period_start, current_period_end)
    values (p_user, p_plan_version, 'active', p_provider, p_provider_customer_ref, p_provider_subscription_ref, p_period_start, p_period_end)
    returning id into v_id;
  return v_id;
end $$;

-- One time setup, run by the project owner in the SQL editor. Not callable from the API.
create function public.billing_set_secret(p_secret text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if p_secret is null or length(p_secret) < 32 then raise exception 'secret_too_short' using errcode = '22023'; end if;
  insert into public.billing_secret_config (id, secret_hash) values (1, encode(extensions.digest(convert_to(p_secret, 'utf8'), 'sha256'), 'hex'))
    on conflict (id) do update set secret_hash = excluded.secret_hash, updated_at = now();
end $$;

-- ---------------------------------------------------------------------------------------
-- 10. Admin functions (platform admins only, every change is audited)
-- ---------------------------------------------------------------------------------------
create function public.admin_billing_set_mode(p_mode text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_old text;
begin
  perform public._billing_admin_only();
  if p_mode is null or p_mode not in ('off', 'shadow', 'enforce') then raise exception 'bad_mode' using errcode = '22023'; end if;
  if p_mode <> 'off' and not exists (select 1 from public.billing_secret_config where id = 1) then
    raise exception 'secret_not_configured' using errcode = '55000';
  end if;
  if p_mode = 'enforce' then
    -- Enforcement needs real decisions first: every enabled feature has a unit and the default plan has every allowance.
    if exists (select 1 from public.billing_features where enabled and unit is null)
       or not exists (select 1 from public.billing_plans pl join public.billing_plan_versions v on v.plan_id = pl.id where pl.is_default and pl.status = 'active' and v.status = 'published')
       or exists (
         select 1 from public.billing_features f
          where f.enabled and not exists (
            select 1 from public.billing_plan_allowances a
             where a.feature_key = f.key and a.amount_per_period is not null
               and a.plan_version_id = (select v.id from public.billing_plans pl join public.billing_plan_versions v on v.plan_id = pl.id
                                         where pl.is_default and pl.status = 'active' and v.status = 'published' order by v.version desc limit 1))) then
      raise exception 'not_ready_to_enforce' using errcode = '55000';
    end if;
  end if;
  select mode into v_old from public.billing_settings where id;
  update public.billing_settings set mode = p_mode, updated_at = now(), updated_by = auth.uid() where id;
  perform public._billing_audit('billing_mode_changed', jsonb_build_object('from', v_old, 'to', p_mode));
  return jsonb_build_object('ok', true, 'mode', p_mode);
end $$;

create function public.admin_billing_set_feature_unit(p_feature text, p_unit text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._billing_admin_only();
  if p_unit is not null and p_unit !~ '^[a-z][a-z0-9_]{1,30}$' then raise exception 'invalid_argument' using errcode = '22023'; end if;
  update public.billing_features set unit = p_unit where key = p_feature;
  if not found then raise exception 'unknown_feature' using errcode = '22023'; end if;
  perform public._billing_audit('feature_unit_set', jsonb_build_object('feature', p_feature, 'unit', p_unit));
  return jsonb_build_object('ok', true);
end $$;

create function public.admin_billing_set_allowance(p_plan_version uuid, p_feature text, p_amount bigint) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._billing_admin_only();
  if p_amount is not null and p_amount < 0 then raise exception 'invalid_argument' using errcode = '22023'; end if;
  update public.billing_plan_allowances set amount_per_period = p_amount where plan_version_id = p_plan_version and feature_key = p_feature;
  if not found then raise exception 'unknown_allowance' using errcode = '22023'; end if;
  perform public._billing_audit('allowance_set', jsonb_build_object('plan_version', p_plan_version, 'feature', p_feature, 'amount', p_amount));
  return jsonb_build_object('ok', true);
end $$;

-- Copies the newest version of a plan (allowances included) into a new draft. Published versions never change.
create function public.admin_billing_new_draft_version(p_plan_key text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.billing_plans; src public.billing_plan_versions; n uuid;
begin
  perform public._billing_admin_only();
  select * into p from public.billing_plans where key = p_plan_key;
  if not found then raise exception 'unknown_plan' using errcode = '22023'; end if;
  if exists (select 1 from public.billing_plan_versions where plan_id = p.id and status = 'draft') then raise exception 'draft_exists' using errcode = '55000'; end if;
  select * into src from public.billing_plan_versions where plan_id = p.id order by version desc limit 1;
  insert into public.billing_plan_versions (plan_id, version, billing_interval, price_minor, currency, provider_price_ref)
    values (p.id, src.version + 1, src.billing_interval, src.price_minor, src.currency, src.provider_price_ref) returning id into n;
  insert into public.billing_plan_allowances (plan_version_id, feature_key, amount_per_period)
    select n, feature_key, amount_per_period from public.billing_plan_allowances where plan_version_id = src.id;
  perform public._billing_audit('plan_version_drafted', jsonb_build_object('plan', p_plan_key, 'version_id', n));
  return n;
end $$;

create function public.admin_billing_set_version_price(p_plan_version uuid, p_price_minor bigint, p_currency text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._billing_admin_only();
  update public.billing_plan_versions set price_minor = p_price_minor, currency = p_currency where id = p_plan_version;
  if not found then raise exception 'unknown_plan_version' using errcode = '22023'; end if;
  perform public._billing_audit('plan_version_price_set', jsonb_build_object('plan_version', p_plan_version, 'price_minor', p_price_minor, 'currency', p_currency));
  return jsonb_build_object('ok', true);
end $$;

-- Publishes a draft. The older published version of the same plan becomes retired.
-- A plan itself stays draft until it is activated separately, so publishing a Premium version does not open sales.
create function public.admin_billing_publish_version(p_plan_version uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.billing_plan_versions;
begin
  perform public._billing_admin_only();
  select * into v from public.billing_plan_versions where id = p_plan_version;
  if not found or v.status <> 'draft' then raise exception 'not_a_draft' using errcode = '22023'; end if;
  update public.billing_plan_versions set status = 'published' where id = v.id;
  update public.billing_plan_versions set status = 'retired' where plan_id = v.plan_id and status = 'published' and id <> v.id;
  perform public._billing_audit('plan_version_published', jsonb_build_object('plan_version', v.id));
  return jsonb_build_object('ok', true);
end $$;

create function public.admin_billing_upsert_model(p_provider text, p_model text, p_kind text, p_status text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._billing_admin_only();
  insert into public.provider_models (provider, model, kind, status) values (p_provider, p_model, p_kind, p_status)
    on conflict (provider, model) do update set kind = excluded.kind, status = excluded.status;
  perform public._billing_audit('provider_model_set', jsonb_build_object('provider', p_provider, 'model', p_model, 'kind', p_kind, 'status', p_status));
  return jsonb_build_object('ok', true);
end $$;

create function public.admin_billing_set_cost_rate(p_provider text, p_model text, p_unit text, p_micro_usd numeric, p_confidence text, p_note text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._billing_admin_only();
  insert into public.provider_cost_rates (provider, model, unit, micro_usd_per_unit, confidence, source_note) values (p_provider, p_model, p_unit, p_micro_usd, p_confidence, p_note);
  perform public._billing_audit('provider_cost_rate_added', jsonb_build_object('provider', p_provider, 'model', p_model, 'unit', p_unit, 'confidence', p_confidence));
  return jsonb_build_object('ok', true);
end $$;

create function public.admin_billing_set_budget(p_provider text, p_period_kind text, p_limit numeric, p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._billing_admin_only();
  if p_provider is null or p_provider !~ '^[a-z0-9_-]{2,32}$' or p_period_kind not in ('day', 'month') or p_enabled is null then
    raise exception 'invalid_argument' using errcode = '22023';
  end if;
  insert into public.provider_budgets (provider, period_kind, limit_micro_usd, enabled) values (p_provider, p_period_kind, p_limit, p_enabled)
    on conflict (provider, period_kind) do update set limit_micro_usd = excluded.limit_micro_usd, enabled = excluded.enabled,
      tripped = false, tripped_at = null, updated_at = now();
  perform public._billing_audit('provider_budget_set', jsonb_build_object('provider', p_provider, 'period', p_period_kind, 'enabled', p_enabled));
  return jsonb_build_object('ok', true);
end $$;

create function public.admin_billing_confirm_cost(p_usage_id bigint, p_cost_micro_usd numeric) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._billing_admin_only();
  if p_cost_micro_usd is null or p_cost_micro_usd < 0 then raise exception 'invalid_argument' using errcode = '22023'; end if;
  update public.provider_usage set cost_micro_usd = p_cost_micro_usd, cost_status = 'confirmed', confirmed_at = now() where id = p_usage_id;
  if not found then raise exception 'unknown_usage' using errcode = '22023'; end if;
  perform public._billing_audit('provider_cost_confirmed', jsonb_build_object('usage_id', p_usage_id));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------------------
-- 11. Row level security and table privileges
--     Ordinary people see nothing. Platform admins can read. Nobody writes from a browser.
-- ---------------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['billing_settings', 'billing_secret_config', 'billing_features', 'billing_plans', 'billing_plan_versions',
    'billing_plan_allowances', 'billing_subscriptions', 'usage_periods', 'usage_operations', 'usage_ledger', 'provider_models',
    'provider_cost_rates', 'provider_usage', 'provider_budgets', 'billing_admin_audit']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    if t <> 'billing_secret_config' then
      execute format('grant select on public.%I to authenticated', t);
      execute format('create policy %I on public.%I for select to authenticated using ((select public.is_platform_admin()))', t || '_admin_read', t);
    end if;
  end loop;
end $$;
revoke all on sequence public.usage_ledger_id_seq, public.provider_usage_id_seq, public.billing_admin_audit_id_seq from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 12. Who may call what
-- ---------------------------------------------------------------------------------------
revoke all on function
  public._billing_append_only(), public._billing_version_referenced(uuid), public._billing_version_guard(), public._billing_allowance_guard(),
  public._billing_subscription_guard(), public._billing_provider_usage_guard(), public._billing_secret_ok(text), public.billing_mode(),
  public._billing_resolve(uuid, timestamptz), public._billing_audit(text, jsonb), public._billing_admin_only(),
  public._usage_replay(public.usage_operations, text, bigint), public.billing_set_secret(text)
  from public, anon, authenticated;

-- Secret protected server entry points. The billing secret is checked inside each function.
revoke all on function
  public.billing_entitlement(text, uuid, text), public.usage_reserve(text, uuid, text, bigint, text, integer),
  public.usage_settle(text, uuid, bigint), public.usage_release(text, uuid, text), public.usage_expire_stale(text, integer),
  public.provider_usage_record(text, text, text, uuid, text, text, jsonb, integer, text), public.provider_budget_check(text, text),
  public.billing_assign_subscription(text, uuid, uuid, text, text, text, timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function
  public.billing_entitlement(text, uuid, text), public.usage_reserve(text, uuid, text, bigint, text, integer),
  public.usage_settle(text, uuid, bigint), public.usage_release(text, uuid, text), public.usage_expire_stale(text, integer),
  public.provider_usage_record(text, text, text, uuid, text, text, jsonb, integer, text), public.provider_budget_check(text, text),
  public.billing_assign_subscription(text, uuid, uuid, text, text, text, timestamptz, timestamptz)
  to anon, authenticated;

-- Admin functions: signed in people only, and a platform admin check runs inside each one.
revoke all on function
  public.admin_billing_set_mode(text), public.admin_billing_set_feature_unit(text, text), public.admin_billing_set_allowance(uuid, text, bigint),
  public.admin_billing_new_draft_version(text), public.admin_billing_set_version_price(uuid, bigint, text), public.admin_billing_publish_version(uuid),
  public.admin_billing_upsert_model(text, text, text, text), public.admin_billing_set_cost_rate(text, text, text, numeric, text, text),
  public.admin_billing_set_budget(text, text, numeric, boolean), public.admin_billing_confirm_cost(bigint, numeric)
  from public, anon, authenticated;
grant execute on function
  public.admin_billing_set_mode(text), public.admin_billing_set_feature_unit(text, text), public.admin_billing_set_allowance(uuid, text, bigint),
  public.admin_billing_new_draft_version(text), public.admin_billing_set_version_price(uuid, bigint, text), public.admin_billing_publish_version(uuid),
  public.admin_billing_upsert_model(text, text, text, text), public.admin_billing_set_cost_rate(text, text, text, numeric, text, text),
  public.admin_billing_set_budget(text, text, numeric, boolean), public.admin_billing_confirm_cost(bigint, numeric)
  to authenticated;
