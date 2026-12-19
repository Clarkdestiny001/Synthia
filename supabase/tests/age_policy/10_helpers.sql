create table public.t_results (n serial, name text, ok boolean, detail text);
create function public.t_chk(p_name text, p_ok boolean, p_detail text default '') returns void language sql as $$
  insert into public.t_results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail) $$;
-- run a SELECT as a role/user; returns json text, or ERR:<message>
create function public.t_q(p_uid text, p_role text, p_sql text) returns text language plpgsql as $$
declare res text;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid, ''), true);
  execute 'set local role ' || p_role;
  execute format('select coalesce(json_agg(t)::text, ''[]'') from (%s) t', p_sql) into res;
  reset role;
  return res;
exception when others then
  reset role;
  return 'ERR:' || sqlerrm;
end $$;
-- run DML/PERFORM as a role/user; returns OK:<rows> or ERR:<message>
create function public.t_dml(p_uid text, p_role text, p_sql text) returns text language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid, ''), true);
  execute 'set local role ' || p_role;
  execute p_sql;
  get diagnostics n = row_count;
  reset role;
  return 'OK:' || n;
exception when others then
  reset role;
  return 'ERR:' || sqlerrm;
end $$;
create function public.t_sec() returns text language sql as $$ select 's3cret-s3cret-s3cret-s3cret-0000' $$;
