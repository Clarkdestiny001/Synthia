\set ON_ERROR_STOP 0
-- State: OLD migrations only. A Nigerian adult and a Ghanaian adult registered while the allowlist was in force.
create or replace function public.t_dobyo(p_years int, p_extra_days int default 0, p_tz text default 'Africa/Lagos') returns date language sql as $$
  select ((public.policy_today(p_tz) - make_interval(years => p_years))::date + p_extra_days) $$;
create or replace function public.t_signup(p_email text, p_meta text, p_provider text default 'email') returns text language plpgsql as $$
begin
  insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values (p_email, p_meta::jsonb, jsonb_build_object('provider', p_provider));
  return 'OK';
exception when others then return 'ERR:' || sqlerrm;
end $$;
create or replace function public.t_meta(p_dob date, p_country text, p_tv text default '1', p_pv text default '1') returns text language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('date_of_birth', p_dob::text, 'country', p_country, 'terms_version', p_tv, 'privacy_version', p_pv))::text $$;
select public.t_signup('rep-ng@test', public.t_meta(public.t_dobyo(30),'NG'));
select public.t_signup('rep-gh@test', public.t_meta(public.t_dobyo(30),'GH'));
select public.t_signup('rep-old@test', public.t_meta(public.t_dobyo(30),'NG','0','0'));
select public.t_signup('rep-teen@test', public.t_meta(public.t_dobyo(17),'NG'));
select public.t_signup('rep-g@test', '{}', 'google');
-- a login-time check had already created the country row with only a detected country
insert into public.user_jurisdiction (user_id, detected_country, detected_at) select id, 'NL', now() from auth.users where email = 'rep-ng@test';
select public.t_chk('R0 before: none of them has any age or acceptance record (the old failure)',
  not exists (select 1 from public.user_age a join auth.users u on u.id=a.user_id where u.email like 'rep-%@test')
  and not exists (select 1 from public.legal_acceptances l join auth.users u on u.id=l.user_id where u.email like 'rep-%@test'));
