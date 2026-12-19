\set ON_ERROR_STOP 0
create or replace function public.t_ev(p_dob date, p_decl text, p_det text default null, p_ass text default 'declared') returns text language sql as $$
  select (public.policy_eval(p_dob, p_decl, p_det, p_ass, null)) ->> 'decision' || ':' || ((public.policy_eval(p_dob, p_decl, p_det, p_ass, null)) ->> 'reason') $$;
create or replace function public.t_lagos() returns date language sql as $$ select public.policy_today('Africa/Lagos') $$;
create or replace function public.t_dobyo(p_years int, p_extra_days int default 0, p_tz text default 'Africa/Lagos') returns date language sql as $$
  select ((public.policy_today(p_tz) - make_interval(years => p_years))::date + p_extra_days) $$;

-- ============ C. country policy decisions ============
select public.t_chk('C1 NG pending (not approved) refuses even an adult', public.t_ev(public.t_dobyo(30),'NG') = 'blocked_region:not_approved', public.t_ev(public.t_dobyo(30),'NG'));
select public.t_chk('C2 unreviewed country refuses new registration', public.t_ev(public.t_dobyo(30),'US') = 'blocked_region:unreviewed', public.t_ev(public.t_dobyo(30),'US'));
select public.t_chk('C3 missing dob / missing country', public.t_ev(null,'NG') = 'needs_dob:no_dob' and public.t_ev(public.t_dobyo(30),null) = 'needs_country:no_country');
select public.t_chk('C4 non admin cannot record a country approval',
  public.t_q('22222222-2222-2222-2222-222222222222','authenticated',$q$select public.admin_set_country_policy('country','NG','adult_only','approved','X',18,'Africa/Lagos',null,'x')$q$) like 'ERR:%forbidden%');
select public.t_chk('C5 approval without a legal reference is refused',
  public.t_q('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_set_country_policy('country','NG','adult_only','approved','',18,'Africa/Lagos',null,'x')$q$) like 'ERR:%legal_reference_required%');
select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_set_country_policy('country','NG','adult_only','approved','TEST-REF-NG-1',18,'Africa/Lagos',current_date + 365,'test approval')$q$);
select public.t_chk('C6 approvals are versioned, old version superseded, one current',
  (select count(*) from public.jurisdiction_policy where scope_code='NG') = 2 and (select count(*) from public.jurisdiction_policy where scope_code='NG' and superseded_at is null) = 1
  and (select version from public.jurisdiction_policy where scope_code='NG' and superseded_at is null) = 2);
select public.t_chk('C7 approval is recorded in the audit with actor',
  exists (select 1 from public.age_audit where event='country_policy_changed' and actor like 'admin:%' and policy_version=2));
select public.t_chk('C8 NG adult 30 allowed', public.t_ev(public.t_dobyo(30),'NG') = 'allow:ok');
select public.t_chk('C9 NG exactly 18 allowed', public.t_ev(public.t_dobyo(18),'NG') = 'allow:ok', public.t_ev(public.t_dobyo(18),'NG'));
select public.t_chk('C10 NG one day short of 18 refused (adult_only)', public.t_ev(public.t_dobyo(18,1),'NG') = 'blocked_age:adult_only_country', public.t_ev(public.t_dobyo(18,1),'NG'));
select public.t_chk('C11 NG exactly 16 and 17 refused, never treated as adults', public.t_ev(public.t_dobyo(16),'NG') = 'blocked_age:adult_only_country' and public.t_ev(public.t_dobyo(17),'NG') = 'blocked_age:adult_only_country');
select public.t_chk('C12 under 16 refused (one day short of 16, 15, 5)', public.t_ev(public.t_dobyo(16,1),'NG') = 'blocked_age:under_min' and public.t_ev(public.t_dobyo(15),'NG') = 'blocked_age:under_min' and public.t_ev(public.t_dobyo(5),'NG') = 'blocked_age:under_min');
select public.t_chk('C13 date of birth in the future refused', (public.policy_eval(current_date + 400,'NG',null,'declared',null) ->> 'decision') = 'blocked_age');

select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_set_country_policy('country','ZZ','open','approved','TEST-REF-ZZ-1',18,'UTC',null,'test open country')$q$);
select public.t_chk('C14 open country: adult allowed, 17 refused because teen tier is disabled',
  public.t_ev(public.t_dobyo(30,0,'UTC'),'ZZ') = 'allow:ok' and public.t_ev(public.t_dobyo(17,0,'UTC'),'ZZ') = 'blocked_age:teen_disabled', public.t_ev(public.t_dobyo(17,0,'UTC'),'ZZ'));
select public.t_chk('C15 launch age 18 keeps exactly 16 out even in an open country', public.t_ev(public.t_dobyo(16,0,'UTC'),'ZZ') = 'blocked_age:teen_disabled');

-- teen architecture behind disabled switches
update public.policy_settings set teen_tier_enabled = true, teen_approval_ref = 'TEST-TEEN-1';
select public.t_chk('C16 global teen switch alone is not enough (country flag still off)', public.t_ev(public.t_dobyo(17,0,'UTC'),'ZZ') = 'blocked_age:teen_disabled');
update public.jurisdiction_policy set teen_available = true, launch_min_age = 16 where scope_code='ZZ' and superseded_at is null;
select public.t_chk('C17 both switches on: 17 gets allow_restricted as a teen', (public.policy_eval(public.t_dobyo(17,0,'UTC'),'ZZ',null,'declared',null) ->> 'decision') = 'allow_restricted' and (public.policy_eval(public.t_dobyo(17,0,'UTC'),'ZZ',null,'declared',null) ->> 'tier') = 'teen');
select public.t_chk('C18 exactly 16 is a teen, one day short of 16 is refused', (public.policy_eval(public.t_dobyo(16,0,'UTC'),'ZZ',null,'declared',null) ->> 'tier') = 'teen' and public.t_ev(public.t_dobyo(16,1,'UTC'),'ZZ') = 'blocked_age:under_min');
select public.t_chk('C19 17 to 18 flips from teen to adult on the birthday', (public.policy_eval(public.t_dobyo(18,1,'UTC'),'ZZ',null,'declared',null) ->> 'tier') = 'teen' and (public.policy_eval(public.t_dobyo(18,0,'UTC'),'ZZ',null,'declared',null) ->> 'tier') = 'adult');
update public.jurisdiction_policy set parental_consent_required = true where scope_code='ZZ' and superseded_at is null;
select public.t_chk('C20 parental consent required with no consent flow: teen stays out', public.t_ev(public.t_dobyo(17,0,'UTC'),'ZZ') = 'blocked_age:parental_consent_unavailable');
update public.jurisdiction_policy set parental_consent_required = false, teen_available = false, launch_min_age = 18 where scope_code='ZZ' and superseded_at is null;
update public.policy_settings set teen_tier_enabled = false, teen_approval_ref = null;

-- discrepancy between declared and detected country
select public.t_chk('C21 declared NG detected US (unreviewed): needs country review', public.t_ev(public.t_dobyo(30),'NG','US') = 'needs_country_review:country_mismatch', public.t_ev(public.t_dobyo(30),'NG','US'));
select public.t_chk('C22 declared ZZ (open) detected NG (adult only): stricter rule applies to a 17 year old', public.t_ev(public.t_dobyo(17,0,'UTC'),'ZZ','NG') = 'blocked_age:adult_only_country', public.t_ev(public.t_dobyo(17,0,'UTC'),'ZZ','NG'));
select public.t_chk('C23 matching detected country changes nothing', public.t_ev(public.t_dobyo(30),'NG','NG') = 'allow:ok');
select public.t_chk('C24 declared unreviewed US, detected approved NG: still blocked (declared decides)', public.t_ev(public.t_dobyo(30),'US','NG') = 'blocked_region:unreviewed');
select public.t_chk('C25 country change can never loosen: declared NG detected ZZ stays adult only', public.t_ev(public.t_dobyo(17),'NG','ZZ') = 'blocked_age:adult_only_country');

-- blocked, withdrawn, region and subdivision policies
select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_set_country_policy('country','KP','blocked','none',null,18,'UTC',null,'blocked')$q$);
select public.t_chk('C26 blocked country', public.t_ev(public.t_dobyo(30,0,'UTC'),'KP') = 'blocked_region:blocked');
select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_set_country_policy('country','NG','adult_only','withdrawn','TEST-REF-NG-1',18,'Africa/Lagos',null,'withdrawn')$q$);
select public.t_chk('C27 withdrawn approval stops new registrations', public.t_ev(public.t_dobyo(30),'NG') = 'blocked_region:not_approved');
select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_set_country_policy('country','NG','adult_only','approved','TEST-REF-NG-2',18,'Africa/Lagos',current_date + 365,'re-approved')$q$);
select public.t_chk('C28 re-approval is a new version', (select version from public.jurisdiction_policy where scope_code='NG' and superseded_at is null) = 4);
insert into public.jurisdiction_region_member values ('EEA','FR'),('EEA','DE');
select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_set_country_policy('region','EEA','open','approved','TEST-REF-EEA',18,'Europe/Paris',null,'region')$q$);
select public.t_chk('C29 region policy covers its member countries only', public.t_ev(public.t_dobyo(30,0,'UTC'),'FR') = 'allow:ok' and public.t_ev(public.t_dobyo(30,0,'UTC'),'ES') = 'blocked_region:unreviewed');
select public.t_dml('11111111-1111-1111-1111-111111111111','authenticated',$q$select public.admin_set_country_policy('subdivision','US-CA','open','approved','TEST-REF-CA',18,'America/Los_Angeles',null,'sub')$q$);
select public.t_chk('C30 subdivision policy beats the country (US-CA open, US unreviewed)', public.t_ev(public.t_dobyo(30,0,'UTC'),'US-CA') = 'allow:ok' and public.t_ev(public.t_dobyo(30,0,'UTC'),'US') = 'blocked_region:unreviewed');
update public.jurisdiction_policy set required_assurance = 'document' where scope_code='ZZ' and superseded_at is null;
select public.t_chk('C31 required assurance above declared: needs_assurance, then allowed once met', public.t_ev(public.t_dobyo(30,0,'UTC'),'ZZ') = 'needs_assurance:assurance_document' and public.t_ev(public.t_dobyo(30,0,'UTC'),'ZZ',null,'document') = 'allow:ok');
update public.jurisdiction_policy set required_assurance = 'declared' where scope_code='ZZ' and superseded_at is null;
update public.jurisdiction_policy set status = 'restricted' where scope_code='ZZ' and superseded_at is null;
select public.t_chk('C33 restricted country: adult gets allow_restricted', (public.policy_eval(public.t_dobyo(30,0,'UTC'),'ZZ',null,'declared',null) ->> 'decision') = 'allow_restricted');
update public.jurisdiction_policy set status = 'open' where scope_code='ZZ' and superseded_at is null;
