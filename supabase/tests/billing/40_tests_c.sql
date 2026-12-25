-- Billing suite C: Premium can not override policy, internal versus customer cost, provider budgets,
-- permissions, ledger reconciliation, and what happens when an allowance is not configured.
\set ON_ERROR_STOP 0

-- ===== P. Premium: draft can not be bought, and never overrides policy =====
select public.t_chk('P01 a draft Premium version can not be assigned through the server function',
  public.t_err(public.t_srv('billing_assign_subscription', format('%L::uuid, %L::uuid, ''paystack'', ''cus_test_1'', ''sub_test_1'', now() - interval ''1 day'', now() + interval ''29 days''', public.t_uid('alice@test'), (select v.id from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'premium' and v.version = 1))), '%plan_not_purchasable%'));
select public.t_chk('P02 nor by a direct insert, even by the database owner',
  public.t_dml(null, 'postgres', format('insert into public.billing_subscriptions (user_id, plan_version_id, status, current_period_start, current_period_end) values (%L, %L, ''active'', now(), now() + interval ''1 month'')', public.t_uid('alice@test'), (select v.id from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'premium' and v.version = 1))) like 'ERR:%plan_not_purchasable%');
select public.t_chk('P03 a signed in person can not insert a subscription for themselves',
  public.t_dml('a1111111-1111-1111-1111-111111111111', 'authenticated', format('insert into public.billing_subscriptions (user_id, plan_version_id, status, current_period_start, current_period_end) values (%L, %L, ''active'', now(), now() + interval ''1 month'')', public.t_uid('alice@test'), (select id from public.billing_plan_versions limit 1))) like 'ERR:%permission denied%');
select public.t_chk('P04 a monthly version can not be published without a price and currency',
  public.t_err(public.t_adm(format('public.admin_billing_publish_version(%L::uuid)', (select v.id from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'premium' and v.version = 1))), '%price_not_configured%')
  and (select v.status from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'premium' and v.version = 1) = 'draft');
select public.t_chk('P05 price and currency must be set together',
  public.t_dml(null, 'postgres', format('update public.billing_plan_versions set price_minor = 100 where id = %L', (select v.id from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'premium' and v.version = 1))) like 'ERR:%check%');
-- Test numbers below are invented fixtures for the disposable database only. No real price or allowance is implied.
select public.t_set('p6', public.t_adm(format('public.admin_billing_set_version_price(%L::uuid, 100, ''XTS'')', (select v.id from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'premium' and v.version = 1))));
select public.t_chk('P06 an admin can set a test price and currency on the draft', public.t_get('p6') ->> 'ok' = 'true');
select public.t_chk('P07 premium allowances (test numbers) can be set on the draft and it can then be published',
  (select bool_and(public.t_adm(format('public.admin_billing_set_allowance(%L::uuid, %L, 1000)', (select v.id from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'premium' and v.version = 1), f)) ->> 'ok' = 'true')
     from (values ('chat'), ('image_generation'), ('voice'), ('web_search')) t(f))
  and public.t_adm(format('public.admin_billing_publish_version(%L::uuid)', (select v.id from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'premium' and v.version = 1))) ->> 'ok' = 'true');
select public.t_chk('P08 a published version of a DRAFT plan still can not be bought (the plan itself is not open)',
  public.t_err(public.t_srv('billing_assign_subscription', format('%L::uuid, %L::uuid, ''paystack'', ''cus_test_1'', ''sub_test_1'', now() - interval ''1 day'', now() + interval ''29 days''', public.t_uid('alice@test'), (select v.id from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'premium' and v.version = 1))), '%plan_not_purchasable%')
  and (select count(*) from public.billing_subscriptions) = 0);
select public.t_chk('P09 there is no function that opens a plan for sale yet (only a database owner could)',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and case when p.prokind = 'f' then pg_get_functiondef(p.oid) end ilike '%update public.billing_plans%') = 0);

-- Test fixture standing in for a future owner decision: open Premium for sale. Done by the database owner in this disposable database only.
update public.billing_plans set status = 'active' where key = 'premium';
select public.t_set('pa', to_jsonb(public.t_srv('billing_assign_subscription', format('%L::uuid, %L::uuid, ''paystack'', ''cus_test_1'', ''sub_test_1'', now() - interval ''1 day'', now() + interval ''29 days''', public.t_uid('alice@test'), (select v.id from public.billing_plan_versions v join public.billing_plans p on p.id = v.plan_id where p.key = 'premium' and v.version = 1)))));
select public.t_chk('P10 once a plan is open, a published version can be assigned (fixture only)', (select count(*) from public.billing_subscriptions where user_id = public.t_uid('alice@test') and status = 'active') = 1);
select public.t_chk('P11 only one live subscription per person', public.t_err(public.t_srv('billing_assign_subscription', format('%L::uuid, %L::uuid, ''paystack'', ''cus_test_2'', ''sub_test_2'', now() - interval ''1 day'', now() + interval ''29 days''', public.t_uid('alice@test'), (select plan_version_id from public.billing_subscriptions limit 1))), '%duplicate key%'));
select public.t_chk('P12 a live Premium subscription resolves to Premium and its own billing period',
  (select plan_key = 'premium' and period_kind = 'billing' from public._billing_resolve(public.t_uid('alice@test'), now()))
  and (select plan_key = 'free' from public._billing_resolve(public.t_uid('alice@test'), now() + interval '60 days')));
select public.t_chk('P13 an adult with Premium (policy off, as shipped) gets the Premium allowance', public.t_res('alice@test', 'chat', 10, 'p13-key-000001') ->> 'remaining' = '990');
select public.t_srv('usage_release', format('%L::uuid, ''test_cleanup''', public.t_op('alice@test', 'p13-key-000001')));

-- Policy: turn age and country enforcement ON in this disposable database (shipped production value is off).
select public.t_adm($q$public.admin_set_country_policy('country','NG','adult_only','approved','TEST-FIXTURE-NG',18,'Africa/Lagos',null,'test fixture')$q$);
update public.policy_settings set enforcement_mode = 'on';
select public.submit_age_gate_server(public.t_sec(), public.t_uid('alice@test'), '1990-03-03', 'NG', '1', '1', null);
select public.submit_age_gate_server(public.t_sec(), public.t_uid('minor@test'), '2010-01-01', 'NG', '1', '1', null);
select public.t_chk('P14 policy fixture: the adult is allowed and the minor is not', public.policy_allows_user(public.t_uid('alice@test'), 'chat') and not public.policy_allows_user(public.t_uid('minor@test'), 'chat'));
select public.t_set('pm', to_jsonb(public.t_srv('billing_assign_subscription', format('%L::uuid, %L::uuid, ''paystack'', ''cus_test_m'', ''sub_test_m'', now() - interval ''1 day'', now() + interval ''29 days''', public.t_uid('minor@test'), (select plan_version_id from public.billing_subscriptions where user_id = public.t_uid('alice@test'))))));
select public.t_chk('P15 a minor can hold a Premium subscription record (billing is separate from policy)', (select count(*) from public.billing_subscriptions where user_id = public.t_uid('minor@test') and status = 'active') = 1);
select public.t_chk('P16 Premium never overrides an age restriction: chat, image, voice and web search are all refused for the minor',
  (select bool_and(public.t_res('minor@test', f, 1, 'p16-' || f || '-0001') ->> 'reason' = 'policy_restricted') from (values ('chat'), ('image_generation'), ('voice'), ('web_search')) t(f))
  and (select count(*) from public.usage_operations where user_id = public.t_uid('minor@test')) = 0
  and (select count(*) from public.usage_periods where user_id = public.t_uid('minor@test')) = 0
  and (select count(*) from public.usage_ledger where user_id = public.t_uid('minor@test')) = 0);
select public.t_chk('P17 the entitlement answer also says policy forbids it, whatever the plan',
  (public.t_srv('billing_entitlement', format('%L::uuid, ''chat''', public.t_uid('minor@test')))) @> '{"policy_allowed": false, "plan": "premium"}'::jsonb);
select public.t_set('p18', public.t_res('minor@test', 'chat', 1, 'p18-key-000001'));
select public.t_chk('P18 the refusal is the country rule for minors (adult only country), and Premium does not change it',
  public.policy_core(public.t_uid('minor@test')) ->> 'reason' is not null and not public.policy_allows_user(public.t_uid('minor@test'), 'chat')
  and public.t_get('p18') ->> 'reason' = 'policy_restricted' and public.t_op('minor@test', 'p18-key-000001') is null
  and (select count(*) from public.jurisdiction_policy where scope_code = 'NG' and superseded_at is null and status = 'adult_only') = 1);
select public.t_chk('P19 the same Premium plan serves the adult in the same country', public.t_res('alice@test', 'chat', 1, 'p19-key-000001') ->> 'ok' = 'true' and public.t_res('alice@test', 'chat', 1, 'p19-key-000001') ->> 'replay' = 'true');
select public.t_srv('usage_release', format('%L::uuid, ''test_cleanup''', public.t_op('alice@test', 'p19-key-000001')));
select public.t_chk('P20 a person with no age profile at all is refused too (policy fails closed, billing does not open it)',
  public.t_res('bob@test', 'chat', 1, 'p20-key-000001') ->> 'reason' = 'policy_restricted');

-- ===== H. Customer usage versus Synthia's own operating cost =====
select public.t_set('snap', (select to_jsonb(s) from (select coalesce(sum(reserved), 0) r, coalesce(sum(consumed), 0) c, coalesce(sum(shadow_units), 0) sh, (select count(*) from public.usage_ledger) l, (select count(*) from public.usage_operations) o from public.usage_periods) s));
select public.t_set('h1', to_jsonb(array[
  public.t_srv('provider_usage_record', $q$'internal', 'memory_extraction', null, 'groq', 'openai/gpt-oss-20b', '{"input_token":100,"output_token":20}'::jsonb, 200, 'ok'$q$) ->> 'ok',
  public.t_srv('provider_usage_record', $q$'internal', 'proactive_checkin', null, 'groq', 'openai/gpt-oss-20b', '{"request":1}'::jsonb, 200, 'ok'$q$) ->> 'ok',
  public.t_srv('provider_usage_record', $q$'internal', 'maintenance', null, 'groq', 'llama-3.1-8b-instant', '{"request":1}'::jsonb, 200, 'ok'$q$) ->> 'ok']));
select public.t_chk('H01 background work is recorded as internal cost without a person, an operation or a category mix-up',
  public.t_get('h1') = '["true","true","true"]'::jsonb
  and (select count(*) from public.provider_usage where origin = 'internal' and user_id is null and operation_id is null and operating_category in ('memory_extraction', 'proactive_checkin')) = 2);
select public.t_chk('H02 and it never touches anyone allowance, usage periods, operations or the customer ledger',
  public.t_get('snap') = (select to_jsonb(s) from (select coalesce(sum(reserved), 0) r, coalesce(sum(consumed), 0) c, coalesce(sum(shadow_units), 0) sh, (select count(*) from public.usage_ledger) l, (select count(*) from public.usage_operations) o from public.usage_periods) s));
select public.t_chk('H03 internal rows must not carry an operation, customer rows must, and categories are checked',
  public.t_err(public.t_srv('provider_usage_record', format('''internal'', ''maintenance'', %L::uuid, ''groq'', ''openai/gpt-oss-20b'', ''{"request":1}''::jsonb, 200, ''ok''', public.t_op('carol@test', 'k1-carol-0001'))), '%invalid_argument%')
  and public.t_err(public.t_srv('provider_usage_record', $q$'internal', null, null, 'groq', 'openai/gpt-oss-20b', '{"request":1}'::jsonb, 200, 'ok'$q$), '%invalid_argument%')
  and public.t_err(public.t_srv('provider_usage_record', $q$'internal', 'gossip', null, 'groq', 'openai/gpt-oss-20b', '{"request":1}'::jsonb, 200, 'ok'$q$), '%invalid_argument%')
  and public.t_err(public.t_srv('provider_usage_record', $q$'customer', null, null, 'groq', 'openai/gpt-oss-20b', '{"request":1}'::jsonb, 200, 'ok'$q$), '%invalid_argument%')
  and public.t_err(public.t_srv('provider_usage_record', format('''customer'', ''maintenance'', %L::uuid, ''groq'', ''openai/gpt-oss-20b'', ''{"request":1}''::jsonb, 200, ''ok''', public.t_op('carol@test', 'k1-carol-0001'))), '%invalid_argument%')
  and public.t_err(public.t_srv('provider_usage_record', $q$'other', null, null, 'groq', 'openai/gpt-oss-20b', '{"request":1}'::jsonb, 200, 'ok'$q$), '%invalid_argument%'));
select public.t_set('h4', public.t_srv('provider_usage_record', format('''customer'', null, %L::uuid, ''groq'', ''openai/gpt-oss-120b'', ''{"input_token":10}''::jsonb, 200, ''ok''', public.t_op('carol@test', 'k1-carol-0001'))));
select public.t_chk('H04 customer provider usage is tied to its operation and person', public.t_get('h4') ->> 'ok' = 'true'
  and (select user_id = public.t_uid('carol@test') and origin = 'customer' and operating_category is null from public.provider_usage where operation_id = public.t_op('carol@test', 'k1-carol-0001')));
select public.t_chk('H05 customer provider usage for an unknown operation is refused',
  public.t_srv('provider_usage_record', $q$'customer', null, gen_random_uuid(), 'groq', 'openai/gpt-oss-120b', '{"request":1}'::jsonb, 200, 'ok'$q$) ->> 'reason' = 'unknown_operation');
-- Cost rates (invented numbers for tests): input 1000, output 3000 micro USD per token. Provider rows with no rate stay unpriced.
select public.t_adm($q$public.admin_billing_set_cost_rate('groq', 'openai/gpt-oss-120b', 'output_token', 3000, 'estimated', 'test fixture, invented')$q$);
select public.t_set('h6', public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'groq', 'openai/gpt-oss-120b', '{"input_token":1000,"output_token":500}'::jsonb, 200, 'ok'$q$));
select public.t_chk('H06 cost = quantity x rate, marked estimated', public.t_get('h6') ->> 'priced' = 'true'
  and (select cost_micro_usd = 2500000 and cost_status = 'estimated' from public.provider_usage where id = (public.t_get('h6') ->> 'id')::bigint));
select public.t_set('h7', public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'groq', 'openai/gpt-oss-120b', '{"input_token":10,"image":1}'::jsonb, 200, 'ok'$q$));
select public.t_chk('H07 one counted unit without a rate makes the whole row unpriced, nothing is guessed', public.t_get('h7') ->> 'priced' = 'false'
  and (select cost_micro_usd is null and cost_status = 'unpriced' from public.provider_usage where id = (public.t_get('h7') ->> 'id')::bigint)
  and (select count(*) from public.provider_usage where origin = 'internal' and operating_category in ('memory_extraction', 'proactive_checkin', 'maintenance') and cost_status = 'unpriced') = 3);
select pg_sleep(0.05);
select public.t_adm($q$public.admin_billing_set_cost_rate('groq', 'openai/gpt-oss-120b', 'input_token', 2000, 'estimated', 'test fixture, newer')$q$);
select public.t_set('h8', public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'groq', 'openai/gpt-oss-120b', '{"input_token":10}'::jsonb, 200, 'ok'$q$));
select public.t_chk('H08 the newest rate in force is used', (select cost_micro_usd = 20000 from public.provider_usage where id = (public.t_get('h8') ->> 'id')::bigint));
select public.t_set('h9', public.t_adm(format('public.admin_billing_confirm_cost(%s, 12345)', (public.t_get('h8') ->> 'id'))));
select public.t_chk('H09 an admin can confirm the real cost; estimated and confirmed stay distinguishable',
  public.t_get('h9') ->> 'ok' = 'true' and (select cost_status = 'confirmed' and cost_micro_usd = 12345 and confirmed_at is not null from public.provider_usage where id = (public.t_get('h8') ->> 'id')::bigint)
  and (select count(*) filter (where cost_status = 'estimated') > 0 and count(*) filter (where cost_status = 'confirmed') > 0 and count(*) filter (where cost_status = 'unpriced') > 0 from public.provider_usage));
select public.t_chk('H10 provider cost rows are facts: no delete, no edits, no second confirmation, no step back',
  public.t_dml(null, 'postgres', 'delete from public.provider_usage') like 'ERR:%append_only%'
  and public.t_dml(null, 'postgres', format('update public.provider_usage set quantities = ''{"request":999}'' where id = %s', public.t_get('h8') ->> 'id')) like 'ERR:%append_only%'
  and public.t_dml(null, 'postgres', format('update public.provider_usage set cost_status = ''estimated'' where id = %s', public.t_get('h8') ->> 'id')) like 'ERR:%append_only%'
  and public.t_err(public.t_adm(format('public.admin_billing_confirm_cost(%s, 1)', public.t_get('h8') ->> 'id')), '%append_only%'));
-- A failed customer call still costs Synthia money, but it is not charged to the person.
select public.t_res('alice@test', 'image_generation', 1, 'h11-key-000001');
select public.t_srv('provider_usage_record', format('''customer'', null, %L::uuid, ''gemini'', ''gemini-image-test'', ''{"request":1}''::jsonb, 503, ''failed''', public.t_op('alice@test', 'h11-key-000001')));
select public.t_srv('usage_release', format('%L::uuid, ''provider_failed''', public.t_op('alice@test', 'h11-key-000001')));
select public.t_chk('H11 a failed provider call is recorded as cost, and the person is not charged for it',
  (select count(*) from public.provider_usage where operation_id = public.t_op('alice@test', 'h11-key-000001') and outcome = 'failed' and http_status = 503) = 1
  and (select consumed = 0 and reserved = 0 from public.t_per('alice@test', 'image_generation')));
select public.t_chk('H12 quantities of the wrong shape are refused (unknown unit, array, text, huge)',
  public.t_err(public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'groq', 'openai/gpt-oss-120b', '{"tokens":5}'::jsonb, 200, 'ok'$q$), '%invalid_argument%')
  and public.t_err(public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'groq', 'openai/gpt-oss-120b', '[1,2]'::jsonb, 200, 'ok'$q$), '%invalid_argument%')
  and public.t_err(public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'groq', 'openai/gpt-oss-120b', '{"request":1}'::jsonb, 999, 'ok'$q$), '%invalid_argument%')
  and public.t_err(public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'Bad Provider', 'openai/gpt-oss-120b', '{"request":1}'::jsonb, 200, 'ok'$q$), '%invalid_argument%')
  and public.t_err(public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'groq', 'openai/gpt-oss-120b', '{"request":99999999999999}'::jsonb, 200, 'ok'$q$), '%invalid_argument%'));

-- ===== Provider budgets =====
select public.t_chk('H13 enforce: the groq day budget from the earlier test is over its limit, so the check says no',
  public.t_srv('provider_budget_check', $q$'groq'$q$) = '{"mode": "enforce", "allowed": false, "tripped": true}'::jsonb);
select public.t_chk('H14 a provider with no budget is allowed (unconfigured means no cap, reported as a risk)', public.t_srv('provider_budget_check', $q$'cartesia'$q$) = '{"mode": "enforce", "allowed": true, "tripped": false}'::jsonb);
select public.t_chk('H15 a budget can not be enabled without a limit', public.t_err(public.t_adm($q$public.admin_billing_set_budget('cartesia', 'month', null, true)$q$), '%check%') or public.t_err(public.t_adm($q$public.admin_billing_set_budget('cartesia', 'month', null, true)$q$), '%violates%'));
select public.t_adm($q$public.admin_billing_upsert_model('gemini', 'gemini-image-test', 'image', 'active')$q$);
select public.t_adm($q$public.admin_billing_set_cost_rate('cartesia', 'sonic-3.6', 'character', 10, 'estimated', 'test fixture, invented')$q$);
select public.t_adm($q$public.admin_billing_set_budget('cartesia', 'month', 5000, true)$q$);
select public.t_set('b1', public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'cartesia', 'sonic-3.6', '{"character":300}'::jsonb, 200, 'ok'$q$));
select public.t_set('b1c', public.t_srv('provider_budget_check', $q$'cartesia'$q$));
select public.t_set('b2', public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'cartesia', 'sonic-3.6', '{"character":300}'::jsonb, 200, 'ok'$q$));
select public.t_set('b2c', public.t_srv('provider_budget_check', $q$'cartesia'$q$));
select public.t_chk('H16 a budget allows spend below its limit and trips once spend reaches it',
  public.t_get('b1c') ->> 'allowed' = 'true' and public.t_get('b2c') ->> 'allowed' = 'false'
  and (select spent_micro_usd = 6000 and tripped from public.provider_budgets where provider = 'cartesia' and period_kind = 'month'));
select public.t_adm($q$public.admin_billing_set_budget('cartesia', 'month', 5000, false)$q$);
select public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'cartesia', 'sonic-3.6', '{"character":300}'::jsonb, 200, 'ok'$q$);
select public.t_chk('H17 a disabled budget never blocks, even when spend is over the limit', public.t_srv('provider_budget_check', $q$'cartesia'$q$) ->> 'allowed' = 'true'
  and (select not tripped from public.provider_budgets where provider = 'cartesia' and period_kind = 'month'));
select public.t_adm($q$public.admin_billing_set_budget('groq', 'day', 90000000, true)$q$);
update public.provider_budgets set window_start = (now() at time zone 'utc')::date - 1, spent_micro_usd = 80000000 where provider = 'groq' and period_kind = 'day';
select public.t_srv('provider_usage_record', $q$'internal', 'other', null, 'groq', 'openai/gpt-oss-120b', '{"input_token":10}'::jsonb, 200, 'ok'$q$);
select public.t_chk('H18 a new day starts a new window: old spend is dropped and the trip is cleared',
  (select window_start = (now() at time zone 'utc')::date and spent_micro_usd = 20000 and not tripped from public.provider_budgets where provider = 'groq' and period_kind = 'day')
  and public.t_srv('provider_budget_check', $q$'groq'$q$) ->> 'allowed' = 'true');
select public.t_chk('H19 budget check arguments are validated', public.t_err(public.t_srv('provider_budget_check', $q$'Bad Provider!'$q$), '%invalid_argument%') and public.t_err(public.t_adm($q$public.admin_billing_set_budget('groq', 'week', 1, true)$q$), '%invalid_argument%'));

-- ===== S. Security: who can see and do what =====
select public.t_chk('S01 anon can not read any billing table',
  (select bool_and(public.t_rows(null, 'anon', t) like 'ERR:%permission denied%') from unnest(array['billing_settings','billing_secret_config','billing_features','billing_plans','billing_plan_versions','billing_plan_allowances','billing_subscriptions','usage_periods','usage_operations','usage_ledger','provider_models','provider_cost_rates','provider_usage','provider_budgets','billing_admin_audit']) t));
select public.t_chk('S02 an ordinary signed in person sees no rows in any billing table, and can not touch the secret table',
  (select bool_and(public.t_rows('a1111111-1111-1111-1111-111111111111', 'authenticated', t) = '0') from unnest(array['billing_settings','billing_features','billing_plans','billing_plan_versions','billing_plan_allowances','billing_subscriptions','usage_periods','usage_operations','usage_ledger','provider_models','provider_cost_rates','provider_usage','provider_budgets','billing_admin_audit']) t)
  and public.t_rows('a1111111-1111-1111-1111-111111111111', 'authenticated', 'billing_secret_config') like 'ERR:%permission denied%');
select public.t_chk('S03 their own usage, ledger and subscription are not exposed to them either (the person has data in all three)',
  (select count(*) from public.usage_periods where user_id = public.t_uid('alice@test')) > 0 and (select count(*) from public.usage_ledger where user_id = public.t_uid('alice@test')) > 0 and (select count(*) from public.billing_subscriptions where user_id = public.t_uid('alice@test')) > 0
  and public.t_rows('a1111111-1111-1111-1111-111111111111', 'authenticated', 'usage_ledger') = '0' and public.t_rows('a1111111-1111-1111-1111-111111111111', 'authenticated', 'billing_subscriptions') = '0' and public.t_rows('a1111111-1111-1111-1111-111111111111', 'authenticated', 'usage_periods') = '0');
select public.t_chk('S04 a platform admin can read the billing tables but never the secret hash',
  public.t_rows('11111111-1111-1111-1111-111111111111', 'authenticated', 'usage_ledger')::int > 0 and public.t_rows('11111111-1111-1111-1111-111111111111', 'authenticated', 'provider_usage')::int > 0
  and public.t_rows('11111111-1111-1111-1111-111111111111', 'authenticated', 'billing_plans')::int = 2
  and public.t_rows('11111111-1111-1111-1111-111111111111', 'authenticated', 'billing_secret_config') like 'ERR:%permission denied%');
select public.t_chk('S05 nobody writes billing tables directly through the API: anon, ordinary and even admin sessions are refused',
  (select bool_and(
      public.t_dml(u, r, format('insert into public.%I default values', t)) like 'ERR:%permission denied%'
      and public.t_dml(u, r, format('update public.%I set %I = %I', t, (select column_name from information_schema.columns where table_schema = 'public' and table_name = t and is_identity = 'NO' order by ordinal_position limit 1), (select column_name from information_schema.columns where table_schema = 'public' and table_name = t and is_identity = 'NO' order by ordinal_position limit 1))) like 'ERR:%permission denied%'
      and public.t_dml(u, r, format('delete from public.%I', t)) like 'ERR:%permission denied%'
      and public.t_dml(u, r, format('truncate public.%I', t)) like 'ERR:%permission denied%')
    from unnest(array['billing_settings','billing_secret_config','billing_features','billing_plans','billing_plan_versions','billing_plan_allowances','billing_subscriptions','usage_periods','usage_operations','usage_ledger','provider_models','provider_cost_rates','provider_usage','provider_budgets','billing_admin_audit']) t
    cross join (values (null::text, 'anon'), ('a1111111-1111-1111-1111-111111111111', 'authenticated'), ('11111111-1111-1111-1111-111111111111', 'authenticated')) as x(u, r)));
select public.t_set('aud0', to_jsonb((select count(*) from public.billing_admin_audit)));
select public.t_chk('S06 all ten admin functions refuse an ordinary signed in person (and write no audit row)',
  (select bool_and(public.t_err(public.t_j(c, 'authenticated', 'a1111111-1111-1111-1111-111111111111'), '%forbidden%')) from unnest(array[
    $q$public.admin_billing_set_mode('off')$q$, $q$public.admin_billing_set_feature_unit('chat', 'message')$q$,
    $q$public.admin_billing_set_allowance(gen_random_uuid(), 'chat', 1)$q$, $q$public.admin_billing_new_draft_version('free')$q$,
    $q$public.admin_billing_set_version_price(gen_random_uuid(), 1, 'XTS')$q$, $q$public.admin_billing_publish_version(gen_random_uuid())$q$,
    $q$public.admin_billing_upsert_model('groq', 'x-model', 'chat', 'active')$q$, $q$public.admin_billing_set_cost_rate('groq', 'openai/gpt-oss-120b', 'request', 1, 'estimated', null)$q$,
    $q$public.admin_billing_set_budget('groq', 'day', 1, true)$q$, $q$public.admin_billing_confirm_cost(1, 1)$q$]) c)
  and (select count(*) from public.billing_admin_audit) = (public.t_get('aud0'))::text::bigint);
select public.t_chk('S07 anon can not even call the admin functions',
  (select bool_and(public.t_err(public.t_j(c, 'anon'), '%permission denied%')) from unnest(array[
    $q$public.admin_billing_set_mode('off')$q$, $q$public.admin_billing_set_feature_unit('chat', 'message')$q$, $q$public.admin_billing_new_draft_version('free')$q$,
    $q$public.admin_billing_confirm_cost(1, 1)$q$, $q$public.admin_billing_set_budget('groq', 'day', 1, true)$q$]) c));
select public.t_chk('S08 execute rights: internal helpers nobody, server functions anon and signed in (secret guarded), admin functions signed in only',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
     and (p.proname ~ '^_billing_' or p.proname = '_usage_replay' or p.proname in ('billing_mode', 'billing_set_secret'))
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))) = 0
  and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
     and p.proname in ('billing_entitlement','usage_reserve','usage_settle','usage_release','usage_expire_stale','provider_usage_record','provider_budget_check','billing_assign_subscription')
     and has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('public', p.oid, 'execute')) = 8
  and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'admin_billing_%'
     and has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('public', p.oid, 'execute')) = 10);
select public.t_chk('S09 every billing SECURITY DEFINER function has a fixed search_path that ends with pg_temp',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef
     and (p.proname ~ '^(_billing_|billing_|usage_|_usage_|admin_billing_)' or p.proname in ('provider_usage_record', 'provider_budget_check'))) >= 20
  and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef
     and (p.proname ~ '^(_billing_|billing_|usage_|_usage_|admin_billing_)' or p.proname in ('provider_usage_record', 'provider_budget_check'))
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%' and c like '%pg_temp')) = 0);
select public.t_chk('S10 no billing function reads user metadata for plan or usage',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
     and (p.proname ~ '^(_billing_|billing_|usage_|_usage_|admin_billing_)' or p.proname in ('provider_usage_record', 'provider_budget_check'))
     and (p.prosrc ~* 'user_meta_?data' or p.prosrc ~* 'raw_app_meta')) = 0);
select public.t_chk('S11 every admin change is audited with who did it, and no audit row contains the secret',
  (select count(distinct action) from public.billing_admin_audit where admin_id = '11111111-1111-1111-1111-111111111111') >= 9
  and (select count(*) from public.billing_admin_audit where detail::text like '%billing-secret%') = 0
  and (select count(*) from public.billing_admin_audit where admin_id is null) = 0
  and (select count(*) from public.billing_admin_audit where action in ('billing_mode_changed', 'feature_unit_set', 'allowance_set', 'plan_version_drafted', 'plan_version_published', 'plan_version_price_set', 'provider_cost_rate_added', 'provider_budget_set', 'provider_cost_confirmed', 'provider_model_set') group by action order by 1 limit 1) >= 1);
select public.t_chk('S12 sequences behind the ledger and audit are not reachable from the API',
  public.t_dml(null, 'anon', $q$select nextval('public.usage_ledger_id_seq')$q$) like 'ERR:%permission denied%'
  and public.t_dml('a1111111-1111-1111-1111-111111111111', 'authenticated', $q$select nextval('public.provider_usage_id_seq')$q$) like 'ERR:%permission denied%');
select public.t_chk('S13 a plan or limit written into the signed in person own record changes nothing',
  (select count(*) from public.billing_subscriptions where user_id = public.t_uid('carol@test')) = 0
  and (select plan_key = 'free' from public._billing_resolve(public.t_uid('carol@test'), now()))
  and public.t_dml('c3333333-3333-3333-3333-333333333333', 'authenticated', $q$update auth.users set raw_user_meta_data = raw_user_meta_data || '{"plan":"premium"}'$q$) like 'ERR:%');

-- ===== R. Ledger and counters reconcile =====
select public.t_chk('R01 every period: reserved and consumed equal what the append-only ledger says',
  (select count(*) from public.usage_periods p
     where p.consumed <> coalesce((select sum(units) from public.usage_ledger l where l.period_id = p.id and l.kind = 'settle'), 0)
        or p.reserved <> coalesce((select coalesce(sum(units) filter (where kind = 'reserve'), 0) - coalesce(sum(units) filter (where kind in ('settle', 'release', 'expire')), 0) from public.usage_ledger l where l.period_id = p.id), 0)) = 0
  and (select count(*) from public.usage_periods) >= 8);
select public.t_chk('R02 every period: reserved equals the units of its open enforce operations, and never exceeds the allowance',
  (select count(*) from public.usage_periods p
     where p.reserved <> coalesce((select sum(reserved_units) from public.usage_operations o where o.period_id = p.id and o.state = 'reserved' and o.mode = 'enforce'), 0)
        or (p.granted is not null and p.reserved + p.consumed > p.granted)) = 0);
select public.t_chk('R03 shadow units match the shadow ledger rows', (select count(*) from public.usage_periods p where p.shadow_units <> coalesce((select sum(units) from public.usage_ledger l where l.period_id = p.id and l.kind = 'shadow'), 0)) = 0);
select public.t_chk('R04 no operation is settled twice: at most one settle row per operation', (select count(*) from (select operation_id from public.usage_ledger where kind = 'settle' group by operation_id having count(*) > 1) x) = 0);

-- ===== K. Unconfigured allowance, new versions, readiness =====
update public.policy_settings set enforcement_mode = 'off';
select public.t_set('k1', to_jsonb(public.t_adm($q$public.admin_billing_new_draft_version('free')$q$)));
select public.t_adm(format('public.admin_billing_set_allowance(%L::uuid, ''voice'', null)', public.t_get('k1') #>> '{}'));
select public.t_adm(format('public.admin_billing_publish_version(%L::uuid)', public.t_get('k1') #>> '{}'));
select public.t_set('k2', public.t_res('carol@test', 'voice', 1, 'k2-voice-carol'));
select public.t_chk('K01 enforce: a feature with an unconfigured allowance is refused, never treated as unlimited',
  public.t_get('k2') ->> 'reason' = 'allowance_unconfigured' and public.t_op('carol@test', 'k2-voice-carol') is null
  and (select granted is null and reserved = 0 and consumed = 0 from public.t_per('carol@test', 'voice')));
select public.t_chk('K02 entitlement shows the allowance as not configured (NULL), not as zero or unlimited',
  (public.t_srv('billing_entitlement', format('%L::uuid, ''voice''', public.t_uid('carol@test')))) @> '{"allowance": null, "remaining": null}'::jsonb);
select public.t_chk('K03 periods already open keep the allowance they started with when a newer version appears',
  (select granted = 5 from public.t_per('dave@test', 'chat')) and (select granted = 100 from public.t_per('erin@test', 'voice')));
select public.t_set('k3', public.t_adm($q$public.admin_billing_set_mode('off')$q$));
select public.t_set('k4', public.t_adm($q$public.admin_billing_set_mode('enforce')$q$));
select public.t_chk('K04 once the default plan has an unconfigured allowance, enforce is refused again and mode stays safe',
  public.t_get('k3') ->> 'mode' = 'off' and public.t_err(public.t_get('k4'), '%not_ready_to_enforce%') and public.billing_mode() = 'off');
select public.t_chk('K05 back in off mode, requests are untouched and nothing is recorded', public.t_res('carol@test', 'chat', 1, 'k5-key-0000001') = '{"ok": true, "mode": "off", "tracked": false}'::jsonb and public.t_op('carol@test', 'k5-key-0000001') is null);
select public.t_chk('K06 a billing function granted to anon returns nothing to a caller with the wrong secret, even in off mode',
  public.t_err(public.t_j(format('public.usage_reserve(%L, %L::uuid, ''chat'', 1, ''k6-key-0000001'', 120)', 'wrong-secret-wrong-secret-wrong-0001', public.t_uid('carol@test'))), '%forbidden%'));
