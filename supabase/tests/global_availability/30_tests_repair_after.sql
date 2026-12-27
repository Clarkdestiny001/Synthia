\set ON_ERROR_STOP 0
-- State: new migration applied, repair script has run (twice).
select public.t_chk('R1 the Nigerian and Ghanaian adults now have age, country, residence, audit and both acceptances (current versions)',
  (select bool_and(
     exists (select 1 from public.user_age a where a.user_id=u.id and a.source='backfill_metadata' and a.assurance_level='declared' and a.verified_at is null)
     and exists (select 1 from public.user_jurisdiction j where j.user_id=u.id and j.declared_country = case u.email when 'rep-ng@test' then 'NG' else 'GH' end)
     and (select count(*) from public.legal_acceptances l where l.user_id=u.id and l.version='1') = 2
     and exists (select 1 from public.age_audit x where x.user_id=u.id and x.event='dob_backfilled'))
   from auth.users u where u.email in ('rep-ng@test','rep-gh@test')));
select public.t_chk('R2 the account with old or missing versions, the 17 year old and the Google account are NOT repaired',
  not exists (select 1 from public.user_age a join auth.users u on u.id=a.user_id where u.email in ('rep-old@test','rep-teen@test','rep-g@test'))
  and not exists (select 1 from public.legal_acceptances l join auth.users u on u.id=l.user_id where u.email in ('rep-old@test','rep-teen@test','rep-g@test')));
select public.t_chk('R3 running the repair twice changed nothing the second time (one age row, two acceptances, one audit row each)',
  (select count(*) from public.user_age a join auth.users u on u.id=a.user_id where u.email='rep-ng@test') = 1
  and (select count(*) from public.legal_acceptances l join auth.users u on u.id=l.user_id where u.email='rep-ng@test') = 2
  and (select count(*) from public.age_audit x join auth.users u on u.id=x.user_id where u.email='rep-ng@test' and x.event='dob_backfilled') = 1);
select public.t_chk('R4 the repaired Nigerian resolves as allow', (public.policy_core((select id from auth.users where email='rep-ng@test'), null, null) ->> 'decision') = 'allow');
select public.t_chk('R5 no account was deleted or changed (5 accounts still exist, metadata intact)',
  (select count(*) from auth.users where email like 'rep-%@test') = 5 and (select raw_user_meta_data ->> 'country' from auth.users where email='rep-ng@test') = 'NG');
select public.t_chk('R6 an existing country row with an empty declared country gets the chosen country, and keeps the detected one',
  (select j.declared_country = 'NG' and j.detected_country = 'NL' from public.user_jurisdiction j join auth.users u on u.id=j.user_id where u.email='rep-ng@test'));
