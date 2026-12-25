-- Billing suite A: shipped defaults, free plan resolution, fail-safe settings, off mode, shadow mode.
-- Everything here runs on a disposable database with invented people. Policy enforcement is OFF in this part (as shipped).
\set ON_ERROR_STOP 0

-- ===== A. Shipped defaults =====
select public.t_chk('A01 billing ships OFF with exactly one settings row', (select count(*) from public.billing_settings) = 1 and public.billing_mode() = 'off');
select public.t_chk('A02 all 15 billing tables have row level security enabled',
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
      and c.relname in ('billing_settings','billing_secret_config','billing_features','billing_plans','billing_plan_versions','billing_plan_allowances','billing_subscriptions','usage_periods','usage_operations','usage_ledger','provider_models','provider_cost_rates','provider_usage','provider_budgets','billing_admin_audit')) = 15);
select public.t_chk('A03 Free is the active default plan with one published version and no price',
  (select count(*) from public.billing_plans where key = 'free' and is_default and status = 'active') = 1
  and (select count(*) from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'free' and v.status = 'published' and v.version = 1 and v.price_minor is null and v.currency is null) = 1);
select public.t_chk('A04 Premium exists as a draft, monthly, not default, with no price and no currency',
  (select count(*) from public.billing_plans where key = 'premium' and status = 'draft' and not is_default) = 1
  and (select count(*) from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'premium' and v.status = 'draft' and v.billing_interval = 'month' and v.price_minor is null and v.currency is null) = 1);
select public.t_chk('A05 every allowance is unconfigured (NULL), none is zero or unlimited',
  (select count(*) from public.billing_plan_allowances) = 8 and (select count(*) from public.billing_plan_allowances where amount_per_period is not null) = 0);
select public.t_chk('A06 the four features exist with no unit chosen',
  (select string_agg(key, ',' order by key) from public.billing_features) = 'chat,image_generation,voice,web_search'
  and (select count(*) from public.billing_features where unit is not null) = 0);
select public.t_chk('A07 no subscriptions, usage, ledger, provider usage or budgets exist yet',
  (select count(*) from public.billing_subscriptions) + (select count(*) from public.usage_periods) + (select count(*) from public.usage_operations)
  + (select count(*) from public.usage_ledger) + (select count(*) from public.provider_usage) + (select count(*) from public.provider_budgets) = 0);
select public.t_chk('A08 no billing secret exists until the owner sets one', (select count(*) from public.billing_secret_config) = 0);
select public.t_chk('A09 provider models are seeded without any price', (select count(*) from public.provider_models) = 4 and (select count(*) from public.provider_cost_rates) = 0);
select public.t_chk('A10 no price is stored anywhere', (select count(*) from public.billing_plan_versions where price_minor is not null or currency is not null) = 0);

-- ===== Free plan resolution =====
select public.t_chk('A11 a person with no subscription resolves to the Free plan, calendar month, UTC month start',
  (select plan_key = 'free' and period_kind = 'calendar_month' and period_start = date_trunc('month', now() at time zone 'utc') at time zone 'utc'
     and version_id = (select v.id from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'free' and v.version = 1)
   from public._billing_resolve(public.t_uid('alice@test'), now())));
select public.t_chk('A12 the period moves with the date and covers exactly one month',
  (select period_start = '2027-03-01 00:00+00' and period_end = '2027-04-01 00:00+00' from public._billing_resolve(public.t_uid('carol@test'), '2027-03-15 12:00+00')));
update auth.users set raw_user_meta_data = raw_user_meta_data || '{"plan":"premium","tier":"premium","subscription":"active"}'::jsonb, raw_app_meta_data = raw_app_meta_data || '{"plan":"premium"}'::jsonb where email = 'alice@test';
select public.t_chk('A13 plan words placed in user metadata change nothing, the person is still Free',
  (select plan_key = 'free' from public._billing_resolve(public.t_uid('alice@test'), now())));

-- ===== B. Missing, invalid and unauthorised settings fail safe =====
select public.t_chk('B01 with no secret configured, every server call is forbidden', public.t_err(public.t_res('alice@test', 'chat', 1, 'b01-key-000001'), '%forbidden%'));
select public.t_chk('B02 an admin cannot leave off before the billing secret exists', public.t_err(public.t_adm($q$public.admin_billing_set_mode('shadow')$q$), '%secret_not_configured%') and public.billing_mode() = 'off');
select public.t_chk('B03 a short secret is refused and nothing is stored', public.t_dml(null, 'postgres', $q$select public.billing_set_secret('too-short')$q$) like 'ERR:%secret_too_short%' and (select count(*) from public.billing_secret_config) = 0);
select public.billing_set_secret(public.t_bsec());
select public.t_chk('B04 the secret is stored as a sha256 hash, never as the secret',
  (select length(secret_hash) = 64 and secret_hash <> public.t_bsec() and position(public.t_bsec() in secret_hash) = 0 from public.billing_secret_config where id = 1));
select public.t_chk('B05 billing_set_secret is not callable by anon or authenticated',
  public.t_dml(null, 'anon', $q$select public.billing_set_secret('x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x')$q$) like 'ERR:%permission denied%'
  and public.t_dml('11111111-1111-1111-1111-111111111111', 'authenticated', $q$select public.billing_set_secret('x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x-x')$q$) like 'ERR:%permission denied%');
-- Wrong secrets for every server entry point.
select public.t_chk('B06 wrong, empty, short and NULL secrets are refused by all eight server functions',
  (select bool_and(public.t_err(public.t_j(format(fmt, sec)), '%forbidden%'))
     from (values
       ('public.billing_entitlement(%s, ''a1111111-1111-1111-1111-111111111111''::uuid, ''chat'')'),
       ('public.usage_reserve(%s, ''a1111111-1111-1111-1111-111111111111''::uuid, ''chat'', 1, ''b06-key-000001'', 120)'),
       ('public.usage_settle(%s, gen_random_uuid(), null)'),
       ('public.usage_release(%s, gen_random_uuid(), ''failed'')'),
       ('public.usage_expire_stale(%s, 10)'),
       ('public.provider_usage_record(%s, ''internal'', ''maintenance'', null, ''groq'', ''openai/gpt-oss-120b'', ''{"request":1}''::jsonb, 200, ''ok'')'),
       ('public.provider_budget_check(%s, ''groq'')'),
       ('public.billing_assign_subscription(%s, ''a1111111-1111-1111-1111-111111111111''::uuid, gen_random_uuid(), null, null, null, now(), now() + interval ''1 day'')'))
       as f(fmt)
     cross join (values (quote_literal('wrong-secret-wrong-secret-wrong-0001')), (quote_literal('')), (quote_literal('short')), ('null::text')) as s(sec)));
select public.t_chk('B07 the existing scheduler secret does not open billing (separate secret)',
  public.t_err(public.t_j(format('public.usage_reserve(%L, %L::uuid, ''chat'', 1, ''b07-key-000001'', 120)', public.t_sec(), public.t_uid('alice@test'))), '%forbidden%')
  and (select secret_hash from public.billing_secret_config) <> (select secret_hash from public.scheduler_config where id = 1));
select public.t_chk('B08 with the secret in place, a good call works (off mode)', public.t_res('alice@test', 'chat', 1, 'b08-key-000001') = '{"ok": true, "mode": "off", "tracked": false}'::jsonb);

-- Missing or invalid mode never turns anything on.
delete from public.billing_settings;
select public.t_chk('B09 a MISSING settings row reads as off', public.billing_mode() = 'off');
select public.t_chk('B10 and a missing settings row still does not block or record',
  public.t_res('alice@test', 'chat', 1, 'b10-key-000001') ->> 'mode' = 'off' and (select count(*) from public.usage_operations) = 0);
insert into public.billing_settings default values;
select public.t_chk('B11 the mode column rejects NULL and unknown values',
  (select count(*) from (select 1) x where true) = 1
  and public.t_dml(null, 'postgres', $q$update public.billing_settings set mode = null$q$) like 'ERR:%'
  and public.t_dml(null, 'postgres', $q$update public.billing_settings set mode = 'unlimited'$q$) like 'ERR:%'
  and public.t_dml(null, 'postgres', $q$update public.billing_settings set mode = 'ENFORCE'$q$) like 'ERR:%'
  and public.billing_mode() = 'off');
select public.t_chk('B12 admin set_mode rejects bad values and NULL',
  public.t_err(public.t_adm($q$public.admin_billing_set_mode('bogus')$q$), '%bad_mode%') and public.t_err(public.t_adm($q$public.admin_billing_set_mode(null)$q$), '%bad_mode%') and public.billing_mode() = 'off');
select public.t_chk('B13 enforce is refused while no feature has a unit or allowance', public.t_err(public.t_adm($q$public.admin_billing_set_mode('enforce')$q$), '%not_ready_to_enforce%') and public.billing_mode() = 'off');
select public.t_chk('B14 a normal signed in person cannot change the mode, anon cannot call it',
  public.t_err(public.t_j($q$public.admin_billing_set_mode('shadow')$q$, 'authenticated', 'a1111111-1111-1111-1111-111111111111'), '%forbidden%')
  and public.t_err(public.t_j($q$public.admin_billing_set_mode('shadow')$q$, 'anon'), '%permission denied%') and public.billing_mode() = 'off');

-- ===== C. Off mode =====
select public.t_chk('C01 off: reserve says ok, untracked, and nothing is held', public.t_res('bob@test', 'chat', 5, 'c01-key-000001') = '{"ok": true, "mode": "off", "tracked": false}'::jsonb);
select public.t_chk('C02 off: no period, operation or ledger row is written',
  (select count(*) from public.usage_periods) + (select count(*) from public.usage_operations) + (select count(*) from public.usage_ledger) = 0);
select public.t_chk('C03 off: provider usage is not recorded and says so',
  public.t_srv('provider_usage_record', $q$'internal', 'maintenance', null, 'groq', 'openai/gpt-oss-120b', '{"request":1}'::jsonb, 200, 'ok'$q$) = '{"ok": true, "tracked": false}'::jsonb
  and (select count(*) from public.provider_usage) = 0);
select public.t_chk('C04 off: the budget check always allows', public.t_srv('provider_budget_check', $q$'groq'$q$) = '{"mode": "off", "allowed": true}'::jsonb);
select public.t_chk('C05 off: bad arguments are still refused (units 0, negative, huge, bad key, bad ttl)',
  public.t_err(public.t_res('bob@test', 'chat', 0, 'c05-key-000001'), '%invalid_argument%') and public.t_err(public.t_res('bob@test', 'chat', -3, 'c05-key-000002'), '%invalid_argument%')
  and public.t_err(public.t_res('bob@test', 'chat', 1000001, 'c05-key-000003'), '%invalid_argument%') and public.t_err(public.t_res('bob@test', 'chat', 1, 'bad key!'), '%invalid_argument%')
  and public.t_err(public.t_res('bob@test', 'chat', 1, 'c05-key-000004', 5), '%invalid_argument%') and public.t_err(public.t_res('bob@test', 'chat', 1, 'c05-key-000005', 901), '%invalid_argument%'));
select public.t_chk('C06 off: an unknown feature is reported', public.t_res('bob@test', 'telepathy', 1, 'c06-key-000001') ->> 'reason' = 'unknown_feature');
select public.t_chk('C07 off: entitlement reads the plan but is read only',
  (public.t_srv('billing_entitlement', format('%L::uuid, ''chat''', public.t_uid('bob@test')))) ->> 'plan' = 'free'
  and (public.t_srv('billing_entitlement', format('%L::uuid, ''chat''', public.t_uid('bob@test')))) ->> 'mode' = 'off'
  and (select count(*) from public.usage_periods) = 0);

-- ===== D. Shadow mode =====
select public.t_set('d01', public.t_adm($q$public.admin_billing_set_mode('shadow')$q$));
select public.t_chk('D01 an admin can move to shadow once the secret exists, and it is audited',
  public.t_get('d01') = '{"ok": true, "mode": "shadow"}'::jsonb and public.billing_mode() = 'shadow'
  and (select count(*) from public.billing_admin_audit where action = 'billing_mode_changed' and detail = '{"from": "off", "to": "shadow"}'::jsonb) = 1);
select public.t_set('d02a', public.t_res('alice@test', 'chat', 3, 'd02-key-000001'));
select public.t_set('d02b', public.t_res('alice@test', 'chat', 3, 'd02-key-000001'));
select public.t_chk('D02 shadow: reserve is ok and tracked, a repeat is a replay of the same operation',
  public.t_get('d02a') ->> 'mode' = 'shadow' and public.t_get('d02a') ->> 'tracked' = 'true' and public.t_get('d02b') ->> 'replay' = 'true'
  and public.t_get('d02a') ->> 'operation_id' = public.t_get('d02b') ->> 'operation_id' and (select count(*) from public.usage_operations where mode = 'shadow') = 1);
select public.t_chk('D03 shadow: nothing is held, allowance stays unconfigured and untouched',
  (select granted is null and reserved = 0 and consumed = 0 from public.t_per('alice@test', 'chat')) and (select count(*) from public.usage_ledger where kind = 'reserve') = 0);
select public.t_set('d04', public.t_srv('usage_settle', format('%L::uuid, null', public.t_op('alice@test', 'd02-key-000001'))));
select public.t_chk('D04 shadow settle records real units in shadow_units only, plus one shadow ledger row',
  public.t_get('d04') = '{"ok": true, "mode": "shadow", "settled_units": 3}'::jsonb
  and (select shadow_units = 3 and reserved = 0 and consumed = 0 from public.t_per('alice@test', 'chat'))
  and (select count(*) from public.usage_ledger where kind = 'shadow' and units = 3) = 1);
select public.t_chk('D05 shadow never blocks, even with no allowance and a very large request',
  public.t_res('alice@test', 'chat', 1000000, 'd05-key-000001') ->> 'ok' = 'true'
  and (select bool_and(public.t_res('alice@test', 'chat', 1000, 'd05-bulk-' || lpad(g::text, 4, '0')) ->> 'ok' = 'true') from generate_series(1, 25) g));
select public.t_chk('D06 shadow: a repeated idempotency key is a replay and adds nothing',
  (select count(*) from public.usage_operations where user_id = public.t_uid('alice@test') and idempotency_key = 'd02-key-000001') = 1
  and public.t_res('alice@test', 'chat', 3, 'd02-key-000001') ->> 'state' = 'settled' and (select count(*) from public.usage_operations where user_id = public.t_uid('alice@test') and idempotency_key = 'd02-key-000001') = 1);
select public.t_set('d07a', public.t_res('bob@test', 'chat', 2, 'd07-key-000001'));
select public.t_set('d07b', public.t_srv('usage_release', format('%L::uuid, ''failed''', public.t_op('bob@test', 'd07-key-000001'))));
select public.t_chk('D07 shadow: releasing writes no ledger row and holds nothing',
  public.t_get('d07a') ->> 'ok' = 'true' and public.t_get('d07b') = '{"ok": true}'::jsonb
  and (select count(*) from public.usage_ledger where user_id = public.t_uid('bob@test')) = 0
  and (select state from public.usage_operations where id = public.t_op('bob@test', 'd07-key-000001')) = 'released');
select public.t_set('d08a', public.t_adm($q$public.admin_billing_set_cost_rate('groq', 'openai/gpt-oss-120b', 'input_token', 1000, 'estimated', 'test fixture, invented')$q$));
select public.t_set('d08b', public.t_adm($q$public.admin_billing_set_budget('groq', 'day', 1500, true)$q$));
select public.t_set('d08c', public.t_srv('provider_usage_record', $q$'internal', 'maintenance', null, 'groq', 'openai/gpt-oss-120b', '{"input_token":2}'::jsonb, 200, 'ok'$q$));
select public.t_set('d08d', public.t_srv('provider_budget_check', $q$'groq'$q$));
select public.t_chk('D08 shadow: the budget check allows even when a budget is over its limit',
  public.t_get('d08a') ->> 'ok' = 'true' and public.t_get('d08b') ->> 'ok' = 'true' and public.t_get('d08c') ->> 'priced' = 'true'
  and (select tripped from public.provider_budgets where provider = 'groq' and period_kind = 'day')
  and public.t_get('d08d') = '{"mode": "shadow", "allowed": true, "tripped": true}'::jsonb);
