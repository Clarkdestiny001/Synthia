-- Owner requests are not safety cases.
--
-- Why this migration exists: escalation 865F0890 was the platform owner's own request to delete three characters,
-- but the investigation treated every escalation without a report as an "automatic confidential information
-- probing" case and wrote "0 attempts" statistics for it. That classification lives in this SQL function, so it
-- cannot be fixed in application code. The change only adds an owner-request branch. Reports and automatic
-- probing escalations behave exactly as before. Nothing is deleted or changed in escalations, reports,
-- characters or the audit log. Only the derived write up in synthia_investigations is rebuilt, and only when
-- someone asks (admin_refresh_investigation) or the migration refreshes the one existing owner case below.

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
  v_owner_req boolean := false;
  v_req_text text;
  v_req_type text;
  v_names text[] := '{}';
  n_req_chats integer := 0;
  n_req_reports integer := 0;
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
    -- A request the verified platform owner made in a chat with Synthia. It is an administrative request, not a
    -- safety incident, and no account is under review.
    if e.report_id is null and e.reason is distinct from v_marker and exists (select 1 from public.platform_admins where user_id = e.created_by) then
      v_owner_req := true;
      v_req_text := coalesce(e.summary, '') || ' ' || coalesce(e.reason, '') || ' ' || coalesce(e.recommended_action, '');
      v_req_type := case when v_req_text ~* '(delete|remove)' and v_req_text ~* '(avatar|character)' then 'character_deletion' else 'other_request' end;
      select coalesce(array_agg(distinct c.name order by c.name), '{}') into v_names
        from public.characters c
        where not coalesce(c.is_system, false)
          and v_req_text ~* ('(^|[^[:alnum:]])' || regexp_replace(c.name, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g') || '([^[:alnum:]]|$)');
      select count(*) into n_req_chats from public.sessions s join public.characters c on c.id = s.character_id
        where c.name = any (v_names) and not coalesce(c.is_system, false);
      select count(*) into n_req_reports from public.reports rp join public.characters c on c.id = rp.character_id
        where c.name = any (v_names) and not coalesce(c.is_system, false);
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
  elsif v_owner_req then
    v_facts := jsonb_build_object(
      'request_source', 'platform_owner',
      'request_type', v_req_type,
      'characters_concerned', to_jsonb(v_names),
      'chats_on_these_characters', n_req_chats,
      'reports_on_these_characters', n_req_reports,
      'safety_incident', false,
      'confidential_probing_relevant', false,
      'account_known', false);
    v_obs := jsonb_build_array(jsonb_build_object('key', 'owner_request',
      'text', 'Raised by the verified platform owner in a chat with Synthia. It is an administrative request, not a safety incident, and no account is under review.'));
    if v_req_type = 'character_deletion' then
      v_obs := v_obs || jsonb_build_array(jsonb_build_object('key', 'deletion_consequences',
        'text', format('Removing these characters would also remove %s chat(s) and detach %s report(s) from them. Names are matched from the wording of the request, so check the list.', n_req_chats, n_req_reports)));
    end if;
    v_step := 'review_request';
    v_why := 'This is the platform owner''s own request, not suspicious behaviour. Review the request and what it would remove, then handle it through the appropriate administrative process.';
    v_summary := case when v_req_type = 'character_deletion'
      then format('Owner request: delete character(s) %s. Not a safety incident.', coalesce(nullif(array_to_string(v_names, ', '), ''), '(none matched)'))
      else 'Owner request raised through Synthia. Not a safety incident.' end;
    v_reason := null;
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

-- Refresh the write up of owner-raised escalations that already exist (derived text only, never acts).
do $do$
declare r record;
begin
  for r in select e.id from public.escalations e
           where e.report_id is null and e.reason is distinct from 'automatic: repeated attempts to access restricted information'
             and exists (select 1 from public.platform_admins pa where pa.user_id = e.created_by)
  loop
    perform public._synthia_investigate(null, r.id, false);
  end loop;
end
$do$;
