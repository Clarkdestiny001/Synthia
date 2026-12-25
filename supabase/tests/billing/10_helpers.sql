-- Billing test helpers. They sit on top of ../age_policy/10_helpers.sql (t_results, t_chk, t_q, t_dml).
create function public.t_bsec() returns text language sql as $$ select 'billing-secret-billing-secret-0001' $$;
create function public.t_uid(p_email text) returns uuid language sql as $$ select id from auth.users where email = p_email $$;
-- Call one SQL expression through the API roles. Returns the jsonb value, or {"err": "<message>"}.
create function public.t_j(p_expr text, p_role text default 'anon', p_uid text default null) returns jsonb language plpgsql as $$
declare r text;
begin
  r := public.t_q(p_uid, p_role, 'select ' || p_expr || ' as v');
  if r like 'ERR:%' then return jsonb_build_object('err', substr(r, 5)); end if;
  return (r::jsonb) -> 0 -> 'v';
end $$;
create function public.t_adm(p_expr text) returns jsonb language sql as $$
  select public.t_j(p_expr, 'authenticated', '11111111-1111-1111-1111-111111111111') $$;
-- Server call with the billing secret. p_rest starts with a comma, for example ", 'user', ...".
create function public.t_srv(p_fn text, p_args text) returns jsonb language sql as $$
  select public.t_j(format('public.%s(%L, %s)', p_fn, public.t_bsec(), p_args)) $$;
create function public.t_res(p_user text, p_feature text, p_units int, p_key text, p_ttl int default 120) returns jsonb language sql as $$
  select public.t_srv('usage_reserve', format('%L::uuid, %L, %s, %L, %s', public.t_uid(p_user), p_feature, p_units, p_key, p_ttl)) $$;
create function public.t_op(p_user text, p_key text) returns uuid language sql as $$
  select id from public.usage_operations where user_id = public.t_uid(p_user) and idempotency_key = p_key $$;
create function public.t_per(p_user text, p_feature text) returns public.usage_periods language sql as $$
  select * from public.usage_periods where user_id = public.t_uid(p_user) and feature_key = p_feature
  order by period_start desc limit 1 $$;
create function public.t_err(p_j jsonb, p_like text) returns boolean language sql as $$
  select coalesce(p_j ->> 'err' like p_like, false) $$;
-- Statements in one SELECT do not run in a predictable order, so checks that depend on an earlier action store the
-- action's result first (t_set) and read it afterwards (t_get).
create table public.t_kv (k text primary key, v jsonb);
create function public.t_set(p_k text, p_v jsonb) returns void language sql as $$
  insert into public.t_kv values (p_k, p_v) on conflict (k) do update set v = excluded.v $$;
create function public.t_get(p_k text) returns jsonb language sql as $$ select v from public.t_kv where k = p_k $$;
-- One word that says what a server answer was: true:new, true:replay, false:allowance_exceeded and so on.
create function public.t_tag(p_j jsonb) returns text language sql as $$
  select coalesce(p_j ->> 'ok', 'err') || ':' || case when p_j ->> 'ok' = 'true' then case when p_j ->> 'replay' = 'true' then 'replay' else 'new' end else coalesce(p_j ->> 'reason', p_j ->> 'err', '?') end $$;
-- Row count a role can see in a table, or ERR:<message>.
create function public.t_rows(p_uid text, p_role text, p_table text) returns text language plpgsql as $$
declare r text;
begin
  r := public.t_q(p_uid, p_role, format('select count(*) as n from public.%I', p_table));
  if r like 'ERR:%' then return r; end if;
  return (r::jsonb) -> 0 ->> 'n';
end $$;
