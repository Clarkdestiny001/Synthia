-- Admin Centre Phase 2: Synthia investigates, warns, and (within limits) pauses chat.
--
-- What this adds
--   1. synthia_investigations : one row per report or automatic case. Facts, observations and the
--      recommendation are kept in separate columns. Built by the database from recorded data only.
--   2. safety_actions : warnings, safety notices and temporary chat restrictions, each with its
--      reason, evidence, duration, status and who acted.
--   3. Three capability rows (issue_warning, record_safety_notice, apply_temp_restriction). Synthia can
--      only act when the capability is enabled, implemented and at the right level.
--   4. Server side enforcement: a restrictive rule on public.messages blocks new user messages while a
--      chat restriction is active. Expiry does not depend on a timer, the rule checks the end time.
--   5. Admin only functions to warn, restrict, lift and decide on proposals.
--   6. User functions that only ever touch the caller's own notices.
--
-- Limits chosen by the owner
--   * A restriction blocks chatting only. Maximum 24 hours when Synthia applies it, and only once per
--     30 days per account. Longer or repeated ones are an administrator decision (admin maximum 168 hours).
--   * Warnings are automatic. Restrictions start as proposals that need the administrator's approval.
--     The administrator can switch the capability to independent later with admin_set_capability.
--
-- What this does NOT do: no permanent bans, no account deletion, no character removal, nothing about
-- age or country policy, billing, models or usage. Synthia has no function that edits her own
-- capabilities. Only the existing admin_set_capability does, and it is administrator only.

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------

create table if not exists public.synthia_investigations (
  id uuid primary key default gen_random_uuid(),
  report_id uuid references public.reports (id) on delete cascade,
  escalation_id uuid references public.escalations (id) on delete cascade,
  subject_user_id uuid,
  subject_character_id uuid,
  summary text not null,
  facts jsonb not null default '{}'::jsonb,
  observations jsonb not null default '[]'::jsonb,
  recommendation jsonb not null default '{}'::jsonb,
  evidence jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint synthia_investigations_has_source check (report_id is not null or escalation_id is not null)
);
create unique index if not exists synthia_investigations_report_uq on public.synthia_investigations (report_id);
create unique index if not exists synthia_investigations_escalation_uq on public.synthia_investigations (escalation_id);
create index if not exists synthia_investigations_subject_idx on public.synthia_investigations (subject_user_id);

create table if not exists public.safety_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('warning', 'notice', 'restriction')),
  scope text not null default 'chat' check (scope = 'chat'),
  status text not null check (status in ('proposed', 'active', 'lifted', 'expired', 'declined', 'issued')),
  reason text not null check (char_length(reason) between 1 and 1000),
  evidence jsonb not null default '[]'::jsonb,
  duration_hours integer,
  starts_at timestamptz,
  ends_at timestamptz,
  created_by_kind text not null check (created_by_kind in ('synthia', 'admin')),
  created_by uuid,
  source_investigation_id uuid references public.synthia_investigations (id) on delete set null,
  dedupe_key text,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  lifted_by uuid,
  lifted_at timestamptz,
  lift_reason text,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  constraint safety_actions_shape check (
    (kind = 'restriction' and duration_hours between 1 and 168 and status in ('proposed', 'active', 'lifted', 'expired', 'declined'))
    or (kind in ('warning', 'notice') and duration_hours is null and ends_at is null and status = 'issued')
  )
);
-- One open restriction per account. Stops double taps and races from creating two.
create unique index if not exists safety_actions_one_open_restriction
  on public.safety_actions (user_id) where kind = 'restriction' and status in ('proposed', 'active');
-- The same automatic decision can never be recorded twice.
create unique index if not exists safety_actions_dedupe_uq on public.safety_actions (dedupe_key) where dedupe_key is not null;
create index if not exists safety_actions_user_idx on public.safety_actions (user_id, created_at desc);

alter table public.synthia_investigations enable row level security;
alter table public.safety_actions enable row level security;

revoke all on public.synthia_investigations from anon, authenticated;
revoke all on public.safety_actions from anon, authenticated;
grant select on public.synthia_investigations to authenticated;
grant select on public.safety_actions to authenticated;

-- Administrators can read. Nobody can write directly. Users cannot read these tables at all,
-- they use my_safety_status() which returns only their own safe fields.
drop policy if exists "Admins read investigations" on public.synthia_investigations;
create policy "Admins read investigations" on public.synthia_investigations
  for select to authenticated using ((select public.is_platform_admin()));
drop policy if exists "Admins read safety actions" on public.safety_actions;
create policy "Admins read safety actions" on public.safety_actions
  for select to authenticated using ((select public.is_platform_admin()));

-- ---------------------------------------------------------------------------------------------
-- Capabilities (rows only, Synthia cannot change them)
-- ---------------------------------------------------------------------------------------------

insert into public.synthia_capabilities (key, label, description, level, implemented, enabled)
values
  ('issue_warning', 'Warn a user', 'Send an in app warning with a reason. Recorded and visible to the administrator.', 'independent', true, true),
  ('record_safety_notice', 'Record a safety notice', 'Record a notice on an account. Recorded and visible to the administrator.', 'independent', true, true),
  ('apply_temp_restriction', 'Pause chat for up to 24 hours', 'Pause chatting on one account for at most 24 hours, once per 30 days. Needs administrator approval unless switched to independent.', 'owner_approval', true, true)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------------------------

create or replace function public._safety_audit(p_actor uuid, p_key text, p_outcome text, p_subject uuid, p_details jsonb)
returns void language sql security definer set search_path = public as $fn$
  select public._synthia_audit(
    coalesce(p_actor, p_subject), p_key, p_outcome,
    coalesce(p_details, '{}'::jsonb) || jsonb_build_object('subject_user', p_subject, 'actor', case when p_actor is null then 'synthia' else p_actor::text end));
$fn$;

-- True only while a chat restriction is in force. Administrators can never be restricted.
create or replace function public._has_chat_restriction(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $fn$
  select exists (
    select 1 from public.safety_actions
    where user_id = p_user and kind = 'restriction' and scope = 'chat' and status = 'active' and ends_at > now()
  ) and not exists (select 1 from public.platform_admins where user_id = p_user);
$fn$;

create or replace function public.has_active_chat_restriction()
returns boolean language sql stable security definer set search_path = public as $fn$
  select public._has_chat_restriction(auth.uid());
$fn$;

-- Moves restrictions whose time is up to "expired" and writes the audit record once.
create or replace function public._safety_sweep()
returns void language plpgsql security definer set search_path = public as $fn$
declare v record;
begin
  for v in
    update public.safety_actions set status = 'expired'
    where kind = 'restriction' and status = 'active' and ends_at <= now()
    returning id, user_id
  loop
    perform public._safety_audit(null, 'safety_restriction_expired', 'performed', v.user_id, jsonb_build_object('safety_action_id', v.id));
  end loop;
end;
$fn$;

-- ---------------------------------------------------------------------------------------------
-- Synthia's own action path. Every limit lives here, on the server.
-- ---------------------------------------------------------------------------------------------

create or replace function public._synthia_take_action(
  p_user uuid, p_kind text, p_reason text, p_evidence jsonb, p_hours integer, p_investigation uuid, p_dedupe text)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare
  v_cap text := case p_kind when 'warning' then 'issue_warning' when 'notice' then 'record_safety_notice' else 'apply_temp_restriction' end;
  v_level text;
  v_hours integer;
  v_id uuid;
begin
  if p_user is null or exists (select 1 from public.platform_admins where user_id = p_user) then return null; end if;
  if p_kind not in ('warning', 'notice', 'restriction') then return null; end if;
  if not exists (select 1 from auth.users where id = p_user) then return null; end if;

  select level into v_level from public.synthia_capabilities where key = v_cap and enabled and implemented;
  if v_level is null or v_level = 'unavailable' then
    perform public._safety_audit(null, 'safety_action_refused', 'refused', p_user, jsonb_build_object('kind', p_kind, 'why', 'capability_off'));
    return null;
  end if;

  if p_kind in ('warning', 'notice') then
    if v_level <> 'independent' then
      perform public._safety_audit(null, 'safety_action_refused', 'needs_approval', p_user, jsonb_build_object('kind', p_kind, 'why', 'needs_approval'));
      return null;
    end if;
    if exists (select 1 from public.safety_actions where user_id = p_user and kind in ('warning', 'notice') and created_by_kind = 'synthia' and created_at > now() - interval '24 hours') then
      perform public._safety_audit(null, 'safety_action_refused', 'refused', p_user, jsonb_build_object('kind', p_kind, 'why', 'rate_limited'));
      return null;
    end if;
    insert into public.safety_actions (user_id, kind, status, reason, evidence, created_by_kind, source_investigation_id, dedupe_key)
    values (p_user, p_kind, 'issued', left(p_reason, 1000), coalesce(p_evidence, '[]'::jsonb), 'synthia', p_investigation, p_dedupe)
    on conflict (dedupe_key) where dedupe_key is not null do nothing
    returning id into v_id;
    if v_id is not null then
      perform public._safety_audit(null, case p_kind when 'warning' then 'safety_warning_issued' else 'safety_notice_recorded' end, 'performed', p_user,
        jsonb_build_object('safety_action_id', v_id, 'investigation_id', p_investigation));
    end if;
    return v_id;
  end if;

  -- restriction
  v_hours := least(greatest(coalesce(p_hours, 24), 1), 24);
  if exists (select 1 from public.safety_actions where user_id = p_user and kind = 'restriction' and status in ('proposed', 'active')) then
    perform public._safety_audit(null, 'safety_action_refused', 'refused', p_user, jsonb_build_object('kind', 'restriction', 'why', 'already_open'));
    return null;
  end if;
  if exists (select 1 from public.safety_actions where user_id = p_user and kind = 'restriction' and created_by_kind = 'synthia'
             and status in ('active', 'lifted', 'expired') and created_at > now() - interval '30 days') then
    perform public._safety_audit(null, 'safety_action_refused', 'refused', p_user, jsonb_build_object('kind', 'restriction', 'why', 'monthly_limit'));
    return null;
  end if;
  begin
    if v_level = 'independent' then
      insert into public.safety_actions (user_id, kind, status, reason, evidence, duration_hours, starts_at, ends_at, created_by_kind, source_investigation_id, dedupe_key)
      values (p_user, 'restriction', 'active', left(p_reason, 1000), coalesce(p_evidence, '[]'::jsonb), v_hours, now(), now() + make_interval(hours => v_hours), 'synthia', p_investigation, p_dedupe)
      on conflict (dedupe_key) where dedupe_key is not null do nothing
      returning id into v_id;
      if v_id is not null then
        perform public._safety_audit(null, 'safety_restriction_applied', 'performed', p_user,
          jsonb_build_object('safety_action_id', v_id, 'hours', v_hours, 'investigation_id', p_investigation));
      end if;
    else
      insert into public.safety_actions (user_id, kind, status, reason, evidence, duration_hours, created_by_kind, source_investigation_id, dedupe_key)
      values (p_user, 'restriction', 'proposed', left(p_reason, 1000), coalesce(p_evidence, '[]'::jsonb), v_hours, 'synthia', p_investigation, p_dedupe)
      on conflict (dedupe_key) where dedupe_key is not null do nothing
      returning id into v_id;
      if v_id is not null then
        perform public._safety_audit(null, 'safety_restriction_proposed', 'needs_approval', p_user,
          jsonb_build_object('safety_action_id', v_id, 'hours', v_hours, 'investigation_id', p_investigation));
      end if;
    end if;
  exception when unique_violation then
    return null;
  end;
  return v_id;
end;
$fn$;

-- ---------------------------------------------------------------------------------------------
-- Investigation builder. Facts come from recorded data. Observations are pattern findings.
-- The recommendation is a rule result. Nothing here reads message meaning or guesses intent.
-- ---------------------------------------------------------------------------------------------

create or replace function public._synthia_investigate(p_report uuid, p_escalation uuid, p_act boolean)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare
  r public.reports%rowtype;
  e public.escalations%rowtype;
  ch public.characters%rowtype;
  v_marker constant text := 'automatic: repeated attempts to access restricted information';
  v_subject uuid;
  v_char uuid;
  v_char_name text;
  v_facts jsonb := '{}'::jsonb;
  v_obs jsonb := '[]'::jsonb;
  v_evidence jsonb := '[]'::jsonb;
  v_basis jsonb := '[]'::jsonb;
  v_step text := 'review_evidence';
  v_why text;
  v_summary text;
  v_reason text;
  v_id uuid;
  v_last_warn timestamptz;
  v_warned_before boolean := false;
  n_other integer := 0;
  n_other_30 integer := 0;
  n_same_cat integer := 0;
  n_people integer := 1;
  n_owner_other integer := 0;
  n_warn integer := 0;
  n_restr integer := 0;
  n_restr_30 integer := 0;
  n_probe_7 integer := 0;
  n_probe_30 integer := 0;
  n_probe_after integer := 0;
  v_elem jsonb;
  v_idx integer;
  v_count integer := 0;
  v_probe record;
begin
  if p_report is not null then
    select * into r from public.reports where id = p_report;
    if not found then return null; end if;
    v_char := r.character_id;
    v_char_name := r.character_name;
    select * into ch from public.characters where id = r.character_id;
    if found and not coalesce(ch.is_system, false) then v_subject := ch.owner_id; end if;

    if r.character_id is not null then
      select count(*), count(*) filter (where created_at > now() - interval '30 days'), count(*) filter (where category = r.category)
        into n_other, n_other_30, n_same_cat
        from public.reports where character_id = r.character_id and id <> r.id;
      select count(distinct reporter_id) into n_people from public.reports where character_id = r.character_id;
    end if;
    if v_subject is not null then
      select count(*) into n_owner_other from public.reports x join public.characters c on c.id = x.character_id
        where c.owner_id = v_subject and x.id <> r.id and x.character_id is distinct from r.character_id;
    end if;

    for v_elem, v_idx in
      select e2.value, e2.ordinality::integer from jsonb_array_elements(coalesce(r.evidence, '[]'::jsonb)) with ordinality as e2(value, ordinality)
    loop
      if coalesce(v_elem ->> 'role', '') <> 'user' and v_count < 6 then
        v_evidence := v_evidence || jsonb_build_array(jsonb_build_object(
          'ref', 'evidence[' || (v_idx - 1) || ']', 'role', v_elem ->> 'role', 'at', v_elem ->> 'created_at',
          'excerpt', left(coalesce(v_elem ->> 'content', ''), 200)));
        v_count := v_count + 1;
      end if;
    end loop;
  elsif p_escalation is not null then
    select * into e from public.escalations where id = p_escalation;
    if not found then return null; end if;
    if e.reason = v_marker and not exists (select 1 from public.platform_admins where user_id = e.created_by) then
      v_subject := e.created_by;
    end if;
    if v_subject is not null then
      select count(*) filter (where created_at > now() - interval '7 days'), count(*) filter (where created_at > now() - interval '30 days')
        into n_probe_7, n_probe_30 from public.synthia_actions where user_id = v_subject and capability_key = 'confidential_probe';
      for v_probe in
        select id, created_at, details from public.synthia_actions
        where user_id = v_subject and capability_key = 'confidential_probe' and created_at > now() - interval '30 days'
        order by created_at desc limit 6
      loop
        v_evidence := v_evidence || jsonb_build_array(jsonb_build_object(
          'ref', 'synthia_actions:' || v_probe.id, 'role', 'user', 'at', v_probe.created_at,
          'excerpt', left(coalesce(v_probe.details ->> 'excerpt', ''), 160), 'category', v_probe.details ->> 'category'));
      end loop;
    end if;
  else
    return null;
  end if;

  -- Safety history of the account being looked at
  if v_subject is not null then
    select count(*) filter (where kind = 'warning'),
           count(*) filter (where kind = 'restriction' and status in ('active', 'lifted', 'expired')),
           count(*) filter (where kind = 'restriction' and status in ('active', 'lifted', 'expired') and created_at > now() - interval '30 days')
      into n_warn, n_restr, n_restr_30 from public.safety_actions where user_id = v_subject;
    select max(created_at) into v_last_warn from public.safety_actions
      where user_id = v_subject and kind = 'warning'
        and created_at < coalesce((select created_at from public.reports where id = p_report), (select created_at from public.escalations where id = p_escalation));
    v_warned_before := v_last_warn is not null;
    if p_escalation is not null and v_last_warn is not null then
      select count(*) into n_probe_after from public.synthia_actions
        where user_id = v_subject and capability_key = 'confidential_probe' and created_at > v_last_warn;
    end if;
  end if;

  -- FACTS: counts and values read straight from the records
  if p_report is not null then
    v_facts := jsonb_build_object(
      'report_category', r.category, 'report_status', r.status, 'character_name', v_char_name,
      'messages_attached', r.evidence_count, 'reporter_wrote_reason', coalesce(btrim(r.reason), '') <> '',
      'other_reports_same_character', n_other, 'other_reports_same_character_30d', n_other_30,
      'other_reports_same_category', n_same_cat, 'different_people_reporting_character', n_people,
      'reports_about_owners_other_characters', n_owner_other,
      'account_known', v_subject is not null, 'earlier_warnings', n_warn, 'earlier_restrictions', n_restr);
    if n_other >= 1 then v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'repeat_reports',
      'text', format('%s other report(s) about this character are on record, %s of them in the last 30 days.', n_other, n_other_30))); end if;
    if n_people >= 2 then v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'several_reporters',
      'text', format('%s different people have reported this character.', n_people))); end if;
    if n_same_cat >= 1 then v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'same_category',
      'text', format('%s earlier report(s) used the same category (%s).', n_same_cat, r.category))); end if;
    if n_owner_other >= 1 then v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'owner_other_characters',
      'text', format('The account that owns this character also has %s report(s) about its other characters.', n_owner_other))); end if;
    if n_warn >= 1 or n_restr >= 1 then v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'safety_history',
      'text', format('This account has %s earlier warning(s) and %s earlier restriction(s).', n_warn, n_restr))); end if;
    if coalesce(btrim(r.reason), '') = '' then v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'no_written_reason',
      'text', 'The reporter did not write a reason, so the attached messages are the only evidence.')); end if;
    if n_other = 0 and n_owner_other = 0 and n_warn = 0 and n_restr = 0 then v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'isolated',
      'text', 'This is the only report about this character on record, and the account has no safety history.')); end if;
    v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'content_not_judged',
      'text', 'Synthia has not decided whether the attached messages break a rule. Read them before acting.'));

    if v_subject is null then
      v_step := 'review_evidence'; v_why := 'There is no ordinary account to act on (system character or no owner), so only a review makes sense.';
    elsif n_restr_30 >= 1 or n_restr >= 2 then
      v_step := 'admin_decision'; v_why := 'The account was restricted recently or more than once, which is beyond what Synthia may do alone.';
      v_basis := '["earlier_restrictions"]'::jsonb;
    elsif v_warned_before and (n_other >= 1 or n_owner_other >= 1) then
      v_step := 'propose_restriction'; v_why := 'The account was warned before this report and further reports followed.';
      v_basis := '["earlier_warnings","other_reports_same_character"]'::jsonb;
    elsif n_people >= 2 then
      v_step := 'warn'; v_why := 'Two or more different people have reported this character.';
      v_basis := '["different_people_reporting_character"]'::jsonb;
    else
      v_step := 'review_evidence';
      v_why := case when n_other >= 1 or n_owner_other >= 1 then 'There are earlier reports but not from different people, so a person should look first.'
                    else 'A single report is not enough for an action. A person should look at the evidence.' end;
      v_basis := '["other_reports_same_character"]'::jsonb;
    end if;
    v_summary := format('Report about "%s" (%s). %s other report(s) on record. Recommended step: %s.',
      coalesce(v_char_name, 'a character'), r.category, n_other, v_step);
    v_reason := format('We received reports about your character "%s". Please check that it follows the community rules.', coalesce(v_char_name, 'a character'));
  else
    v_facts := jsonb_build_object(
      'automatic_case', e.reason = v_marker, 'account_known', v_subject is not null,
      'confidential_attempts_7d', n_probe_7, 'confidential_attempts_30d', n_probe_30,
      'earlier_warnings', n_warn, 'earlier_restrictions', n_restr, 'attempts_since_last_warning', n_probe_after);
    if v_subject is not null and n_probe_7 >= 3 then v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'repeated_attempts',
      'text', format('%s attempts to get confidential information in 7 days (%s in 30 days).', n_probe_7, n_probe_30))); end if;
    if v_subject is not null and n_warn >= 1 then v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'safety_history',
      'text', format('This account has %s earlier warning(s) and %s earlier restriction(s).', n_warn, n_restr))); end if;
    if v_subject is null then v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'not_an_automatic_case',
      'text', 'This case was raised by a person talking to Synthia, so there is no account under review.')); end if;

    if v_subject is null then
      v_step := 'review_evidence'; v_why := 'Nothing points at an account. A person should read the case.';
    elsif n_restr_30 >= 1 then
      v_step := 'admin_decision'; v_why := 'The account was restricted in the last 30 days.'; v_basis := '["earlier_restrictions"]'::jsonb;
    elsif v_warned_before and n_probe_after >= 3 then
      v_step := 'propose_restriction'; v_why := 'The attempts continued after a warning.'; v_basis := '["attempts_since_last_warning"]'::jsonb;
    elsif not exists (select 1 from public.safety_actions where user_id = v_subject and kind = 'warning' and created_at > now() - interval '30 days') then
      v_step := 'warn'; v_why := 'Repeated attempts and no warning in the last 30 days.'; v_basis := '["confidential_attempts_7d"]'::jsonb;
    else
      v_step := 'review_evidence'; v_why := 'The account was warned recently. A person should decide what comes next.';
    end if;
    v_summary := format('Automatic case: %s attempt(s) to get confidential information in 7 days. Recommended step: %s.', n_probe_7, v_step);
    v_reason := 'Several of your messages tried to get confidential information about how Synthia works. Please stop. Repeated attempts can lead to a temporary pause on chatting.';
  end if;

  if p_report is not null then
    insert into public.synthia_investigations (report_id, subject_user_id, subject_character_id, summary, facts, observations, recommendation, evidence)
    values (p_report, v_subject, v_char, v_summary, v_facts, v_obs,
      jsonb_build_object('step', v_step, 'why', v_why, 'basis', v_basis), v_evidence)
    on conflict (report_id) do update set subject_user_id = excluded.subject_user_id, subject_character_id = excluded.subject_character_id,
      summary = excluded.summary, facts = excluded.facts, observations = excluded.observations,
      recommendation = excluded.recommendation, evidence = excluded.evidence, updated_at = now()
    returning id into v_id;
  else
    insert into public.synthia_investigations (escalation_id, subject_user_id, summary, facts, observations, recommendation, evidence)
    values (p_escalation, v_subject, v_summary, v_facts, v_obs,
      jsonb_build_object('step', v_step, 'why', v_why, 'basis', v_basis), v_evidence)
    on conflict (escalation_id) do update set subject_user_id = excluded.subject_user_id,
      summary = excluded.summary, facts = excluded.facts, observations = excluded.observations,
      recommendation = excluded.recommendation, evidence = excluded.evidence, updated_at = now()
    returning id into v_id;
  end if;

  if p_act and v_subject is not null then
    if v_step = 'warn' then
      perform public._synthia_take_action(v_subject, 'warning', v_reason, jsonb_build_array(jsonb_build_object('investigation_id', v_id)), null, v_id, 'inv:' || v_id || ':warn');
    elsif v_step = 'propose_restriction' then
      perform public._synthia_take_action(v_subject, 'restriction',
        'Chat is paused for a short time after repeated issues that you were already warned about.',
        jsonb_build_array(jsonb_build_object('investigation_id', v_id)), 24, v_id, 'inv:' || v_id || ':restrict');
    end if;
  end if;
  return v_id;
end;
$fn$;

-- Run automatically. A failure here must never stop a report or escalation from being saved.
create or replace function public._trg_investigate_report()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  begin
    perform public._synthia_investigate(new.id, null, true);
  exception when others then
    raise warning 'synthia investigation failed: %', sqlerrm;
  end;
  return new;
end;
$fn$;

create or replace function public._trg_investigate_escalation()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  begin
    if new.report_id is not null then
      perform public._synthia_investigate(new.report_id, null, true);
    else
      perform public._synthia_investigate(null, new.id, true);
    end if;
  exception when others then
    raise warning 'synthia investigation failed: %', sqlerrm;
  end;
  return new;
end;
$fn$;

drop trigger if exists trg_investigate_report on public.reports;
create trigger trg_investigate_report after insert on public.reports
  for each row execute function public._trg_investigate_report();
drop trigger if exists trg_investigate_escalation on public.escalations;
create trigger trg_investigate_escalation after insert on public.escalations
  for each row execute function public._trg_investigate_escalation();

-- ---------------------------------------------------------------------------------------------
-- Administrator functions
-- ---------------------------------------------------------------------------------------------

-- Recompute an investigation on request. Never acts, only refreshes the write up.
create or replace function public.admin_refresh_investigation(p_report uuid, p_escalation uuid)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare v_id uuid;
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if (p_report is null) = (p_escalation is null) then raise exception 'one_source_required' using errcode = 'P0001'; end if;
  v_id := public._synthia_investigate(p_report, p_escalation, false);
  if v_id is null then raise exception 'source_not_found' using errcode = 'P0001'; end if;
  perform public._safety_audit(auth.uid(), 'owner_refresh_investigation', 'performed',
    (select subject_user_id from public.synthia_investigations where id = v_id), jsonb_build_object('investigation_id', v_id));
  return v_id;
end;
$fn$;

create or replace function public.admin_issue_warning(p_user uuid, p_kind text, p_reason text, p_investigation uuid default null)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare v_id uuid; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_kind not in ('warning', 'notice') then raise exception 'invalid_kind' using errcode = 'P0001'; end if;
  if char_length(v_reason) < 1 or char_length(v_reason) > 1000 then raise exception 'invalid_reason' using errcode = 'P0001'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'user_not_found' using errcode = 'P0001'; end if;
  if exists (select 1 from public.platform_admins where user_id = p_user) then raise exception 'cannot_target_admin' using errcode = 'P0001'; end if;
  if exists (select 1 from public.safety_actions where user_id = p_user and kind = p_kind and reason = v_reason and created_at > now() - interval '10 minutes') then
    raise exception 'duplicate_action' using errcode = 'P0001';
  end if;
  insert into public.safety_actions (user_id, kind, status, reason, evidence, created_by_kind, created_by, source_investigation_id)
  values (p_user, p_kind, 'issued', v_reason, case when p_investigation is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('investigation_id', p_investigation)) end,
    'admin', auth.uid(), p_investigation)
  returning id into v_id;
  perform public._safety_audit(auth.uid(), case p_kind when 'warning' then 'safety_warning_issued' else 'safety_notice_recorded' end, 'performed', p_user,
    jsonb_build_object('safety_action_id', v_id, 'investigation_id', p_investigation));
  return v_id;
end;
$fn$;

create or replace function public.admin_apply_restriction(p_user uuid, p_reason text, p_hours integer, p_investigation uuid default null)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare v_id uuid; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_hours is null or p_hours < 1 or p_hours > 168 then raise exception 'invalid_duration' using errcode = 'P0001'; end if;
  if char_length(v_reason) < 1 or char_length(v_reason) > 1000 then raise exception 'invalid_reason' using errcode = 'P0001'; end if;
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'user_not_found' using errcode = 'P0001'; end if;
  if exists (select 1 from public.platform_admins where user_id = p_user) then raise exception 'cannot_target_admin' using errcode = 'P0001'; end if;
  begin
    insert into public.safety_actions (user_id, kind, status, reason, evidence, duration_hours, starts_at, ends_at, created_by_kind, created_by, source_investigation_id)
    values (p_user, 'restriction', 'active', v_reason,
      case when p_investigation is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('investigation_id', p_investigation)) end,
      p_hours, now(), now() + make_interval(hours => p_hours), 'admin', auth.uid(), p_investigation)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'already_restricted' using errcode = 'P0001';
  end;
  perform public._safety_audit(auth.uid(), 'safety_restriction_applied', 'performed', p_user,
    jsonb_build_object('safety_action_id', v_id, 'hours', p_hours, 'investigation_id', p_investigation));
  return v_id;
end;
$fn$;

create or replace function public.admin_decide_safety_action(p_id uuid, p_decision text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $fn$
declare v public.safety_actions%rowtype;
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_decision not in ('approved', 'declined') then raise exception 'invalid_decision' using errcode = 'P0001'; end if;
  if p_decision = 'approved' then
    update public.safety_actions
       set status = 'active', starts_at = now(), ends_at = now() + make_interval(hours => duration_hours),
           decided_by = auth.uid(), decided_at = now(), decision_note = left(p_note, 1000)
     where id = p_id and kind = 'restriction' and status = 'proposed'
     returning * into v;
  else
    update public.safety_actions
       set status = 'declined', decided_by = auth.uid(), decided_at = now(), decision_note = left(p_note, 1000)
     where id = p_id and kind = 'restriction' and status = 'proposed'
     returning * into v;
  end if;
  if not found then raise exception 'not_pending' using errcode = 'P0001'; end if;
  perform public._safety_audit(auth.uid(), case p_decision when 'approved' then 'safety_restriction_applied' else 'safety_restriction_declined' end,
    'performed', v.user_id, jsonb_build_object('safety_action_id', v.id, 'decision', p_decision, 'approved_proposal', true));
end;
$fn$;

create or replace function public.admin_lift_restriction(p_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $fn$
declare v public.safety_actions%rowtype;
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.safety_actions
     set status = 'lifted', lifted_by = auth.uid(), lifted_at = now(), lift_reason = left(p_reason, 1000)
   where id = p_id and kind = 'restriction' and status = 'active' and ends_at > now()
   returning * into v;
  if not found then raise exception 'not_active' using errcode = 'P0001'; end if;
  perform public._safety_audit(auth.uid(), 'safety_restriction_lifted', 'performed', v.user_id, jsonb_build_object('safety_action_id', v.id));
end;
$fn$;

-- Brings the time based status up to date, for the Admin Centre to call when it loads.
create or replace function public.admin_sweep_restrictions()
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform public._safety_sweep();
end;
$fn$;

-- ---------------------------------------------------------------------------------------------
-- Functions for the signed in person, only about themselves
-- ---------------------------------------------------------------------------------------------

create or replace function public.my_safety_status()
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare v_user uuid := auth.uid(); v_restriction record; v_notices jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  perform public._safety_sweep();
  select id, reason, ends_at into v_restriction from public.safety_actions
    where user_id = v_user and kind = 'restriction' and status = 'active' and ends_at > now()
      and not exists (select 1 from public.platform_admins where user_id = v_user)
    limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'reason', reason, 'created_at', created_at) order by created_at desc), '[]'::jsonb)
    into v_notices from public.safety_actions
    where user_id = v_user and kind in ('warning', 'notice') and acknowledged_at is null and created_at > now() - interval '60 days';
  return jsonb_build_object(
    'restricted', v_restriction.id is not null,
    'restriction', case when v_restriction.id is null then null
      else jsonb_build_object('id', v_restriction.id, 'reason', v_restriction.reason, 'ends_at', v_restriction.ends_at) end,
    'notices', v_notices);
end;
$fn$;

create or replace function public.acknowledge_safety_notice(p_id uuid)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '28000'; end if;
  update public.safety_actions set acknowledged_at = now()
   where id = p_id and user_id = auth.uid() and kind in ('warning', 'notice') and acknowledged_at is null;
end;
$fn$;

-- ---------------------------------------------------------------------------------------------
-- Server side enforcement: no new user messages while a chat restriction is active.
-- Replies already in flight are not blocked, only messages the restricted person sends.
-- ---------------------------------------------------------------------------------------------

drop policy if exists safety_chat_restriction on public.messages;
create policy safety_chat_restriction on public.messages
  as restrictive for insert to authenticated
  with check (role <> 'user' or (select not public.has_active_chat_restriction()));

-- ---------------------------------------------------------------------------------------------
-- Permissions. Internal helpers are not callable by anyone but the database itself.
-- ---------------------------------------------------------------------------------------------

revoke all on function public._safety_audit(uuid, text, text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public._has_chat_restriction(uuid) from public, anon, authenticated;
revoke all on function public._safety_sweep() from public, anon, authenticated;
revoke all on function public._synthia_take_action(uuid, text, text, jsonb, integer, uuid, text) from public, anon, authenticated;
revoke all on function public._synthia_investigate(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public._trg_investigate_report() from public, anon, authenticated;
revoke all on function public._trg_investigate_escalation() from public, anon, authenticated;

revoke all on function public.has_active_chat_restriction() from public, anon;
revoke all on function public.admin_refresh_investigation(uuid, uuid) from public, anon;
revoke all on function public.admin_issue_warning(uuid, text, text, uuid) from public, anon;
revoke all on function public.admin_apply_restriction(uuid, text, integer, uuid) from public, anon;
revoke all on function public.admin_decide_safety_action(uuid, text, text) from public, anon;
revoke all on function public.admin_lift_restriction(uuid, text) from public, anon;
revoke all on function public.admin_sweep_restrictions() from public, anon;
revoke all on function public.my_safety_status() from public, anon;
revoke all on function public.acknowledge_safety_notice(uuid) from public, anon;

grant execute on function public.has_active_chat_restriction() to authenticated;
grant execute on function public.admin_refresh_investigation(uuid, uuid) to authenticated;
grant execute on function public.admin_issue_warning(uuid, text, text, uuid) to authenticated;
grant execute on function public.admin_apply_restriction(uuid, text, integer, uuid) to authenticated;
grant execute on function public.admin_decide_safety_action(uuid, text, text) to authenticated;
grant execute on function public.admin_lift_restriction(uuid, text) to authenticated;
grant execute on function public.admin_sweep_restrictions() to authenticated;
grant execute on function public.my_safety_status() to authenticated;
grant execute on function public.acknowledge_safety_notice(uuid) to authenticated;
