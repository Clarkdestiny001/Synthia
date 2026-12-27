-- ONE-TIME REPAIR. NOT a migration. Run it by hand in the Supabase SQL Editor, only after migration
-- 20261226230000_global_availability.sql has been applied, and only with the owner's approval.
--
-- Why: before that migration, an adult who registered from a country without an approved policy row (for example Nigeria)
-- was created in auth.users, but the registration trigger refused to write the protected records, because the country
-- counted as unsupported. Those accounts exist with no age record, no country record and no Terms and Privacy
-- acceptance, even though the person ticked both boxes (the signup metadata holds the versions they accepted).
--
-- What it does, and nothing else:
--   * Looks at email accounts that have NO user_age row.
--   * Only for accounts whose signup metadata holds a valid date of birth, a valid country and the CURRENT terms and
--     privacy versions, and only when the policy now says allow or allow_restricted.
--   * Writes the same rows the registration trigger would have written: user_age (source backfill_metadata, assurance
--     stays declared, not verified), user_jurisdiction, residence_history, the two legal_acceptances rows and an
--     age_audit row 'dob_backfilled'.
--   * Never deletes anything. The only update is filling in an EMPTY declared country on an existing country row. Everything else
--     is insert-only, and an account that already has an age record is skipped, so running it twice changes nothing.
--   * Never touches an account that is under the age rules, an account with missing or old versions, or any OAuth account.
--
-- Step 1 is a read-only preview (counts only, no dates of birth). Step 2 writes.

-- Step 1: preview
select count(*) as accounts_that_would_be_repaired
  from auth.users u
 where coalesce(u.raw_app_meta_data ->> 'provider', 'email') = 'email'
   and not exists (select 1 from public.user_age a where a.user_id = u.id)
   and public.safe_date(u.raw_user_meta_data ->> 'date_of_birth') is not null
   and upper(nullif(btrim(u.raw_user_meta_data ->> 'country'), '')) ~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$'
   and (u.raw_user_meta_data ->> 'terms_version') = (select terms_version from public.policy_settings where id)
   and (u.raw_user_meta_data ->> 'privacy_version') = (select privacy_version from public.policy_settings where id)
   and (public.policy_eval(public.safe_date(u.raw_user_meta_data ->> 'date_of_birth'),
                           upper(btrim(u.raw_user_meta_data ->> 'country')), null, 'declared', null) ->> 'decision') in ('allow', 'allow_restricted');

-- Step 2: write
do $$
declare
  s public.policy_settings;
  u record;
  ev jsonb;
  dob date;
  country text;
  n integer := 0;
begin
  select * into s from public.policy_settings where id;
  for u in
    select id, raw_user_meta_data as meta from auth.users
     where coalesce(raw_app_meta_data ->> 'provider', 'email') = 'email'
       and not exists (select 1 from public.user_age a where a.user_id = auth.users.id)
  loop
    dob := public.safe_date(u.meta ->> 'date_of_birth');
    country := upper(nullif(btrim(u.meta ->> 'country'), ''));
    continue when dob is null or country is null or country !~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$';
    continue when (u.meta ->> 'terms_version') is distinct from s.terms_version or (u.meta ->> 'privacy_version') is distinct from s.privacy_version;
    ev := public.policy_eval(dob, country, null, 'declared', null);
    continue when ev ->> 'decision' not in ('allow', 'allow_restricted');

    insert into public.user_age (user_id, date_of_birth, assurance_level, assurance_method, source, legacy)
    values (u.id, dob, 'declared', 'legacy_metadata', 'backfill_metadata', false) on conflict (user_id) do nothing;
    -- A login-time check may already have created the row with only a detected country. Fill in the declared one.
    insert into public.user_jurisdiction (user_id, declared_country, declared_at, status)
    values (u.id, country, now(), 'unknown')
    on conflict (user_id) do update set declared_country = excluded.declared_country, declared_at = excluded.declared_at
      where public.user_jurisdiction.declared_country is null;
    insert into public.residence_history (user_id, country, reason, policy_version)
    values (u.id, country, 'registration', (ev ->> 'policy_version')::int);
    insert into public.legal_acceptances (user_id, document, version, context)
    values (u.id, 'terms', s.terms_version, 'registration'), (u.id, 'privacy', s.privacy_version, 'registration')
    on conflict do nothing;
    insert into public.age_audit (user_id, subject_ref, event, actor, reason, policy_version)
    values (u.id, encode(extensions.digest(u.id::text, 'sha256'), 'hex'), 'dob_backfilled', 'system',
            'registration records written after global availability', (ev ->> 'policy_version')::int);
    n := n + 1;
  end loop;
  raise notice 'repaired % account(s)', n;
end $$;
