-- Billing suite B: plan versions, enforce mode, reservations, settlement, release, idempotency, expiry, ledger immutability.
\set ON_ERROR_STOP 0

-- ===== E. Plan versions become immutable once used, so a new version carries the real allowances =====
select public.t_chk('E01 a version that usage already points at can not have its allowance edited',
  public.t_err(public.t_adm(format('public.admin_billing_set_allowance(%L::uuid, ''chat'', 5)', (select id from public.billing_plan_versions v where v.plan_id = (select id from public.billing_plans where key = 'free') and v.version = 1))), '%plan_version_immutable%'));
select public.t_set('v2', to_jsonb(public.t_adm($q$public.admin_billing_new_draft_version('free')$q$)));
select public.t_chk('E02 a new draft copies the newest version, including its allowances',
  (select count(*) from public.billing_plan_versions where plan_id = (select id from public.billing_plans where key = 'free') and version = 2 and status = 'draft') = 1
  and (select count(*) from public.billing_plan_allowances a join public.billing_plan_versions v on v.id = a.plan_version_id where v.version = 2 and v.plan_id = (select id from public.billing_plans where key = 'free')) = 4);
select public.t_chk('E03 a second draft for the same plan is refused', public.t_err(public.t_adm($q$public.admin_billing_new_draft_version('free')$q$), '%draft_exists%'));
select public.t_chk('E04 units and allowances can be configured by an admin, negative amounts and bad units are refused',
  public.t_adm($q$public.admin_billing_set_feature_unit('chat', 'message')$q$) ->> 'ok' = 'true'
  and public.t_adm($q$public.admin_billing_set_feature_unit('image_generation', 'image')$q$) ->> 'ok' = 'true'
  and public.t_adm($q$public.admin_billing_set_feature_unit('voice', 'character')$q$) ->> 'ok' = 'true'
  and public.t_adm($q$public.admin_billing_set_feature_unit('web_search', 'search')$q$) ->> 'ok' = 'true'
  and public.t_err(public.t_adm($q$public.admin_billing_set_feature_unit('chat', 'Bad Unit!')$q$), '%invalid_argument%')
  and public.t_err(public.t_adm($q$public.admin_billing_set_feature_unit('nothing', 'x1')$q$), '%unknown_feature%'));
select public.t_chk('E05 allowances on the draft: set chat 5, image 2, voice 100, web search 3 (test numbers only), negative refused',
  (select bool_and(public.t_adm(format('public.admin_billing_set_allowance(%L::uuid, %L, %s)', (select id from public.billing_plan_versions where version = 2 and plan_id = (select id from public.billing_plans where key = 'free')), f, n)) ->> 'ok' = 'true')
     from (values ('chat', 5), ('image_generation', 2), ('voice', 100), ('web_search', 3)) t(f, n))
  and public.t_err(public.t_adm(format('public.admin_billing_set_allowance(%L::uuid, ''chat'', -1)', (select id from public.billing_plan_versions where version = 2 and plan_id = (select id from public.billing_plans where key = 'free')))), '%invalid_argument%'));
select public.t_set('pub2', public.t_adm(format('public.admin_billing_publish_version(%L::uuid)', (select id from public.billing_plan_versions where version = 2 and plan_id = (select id from public.billing_plans where key = 'free')))));
select public.t_chk('E06 publishing v2 retires v1, and the retired version can not be edited or deleted',
  public.t_get('pub2') ->> 'ok' = 'true'
  and (select status from public.billing_plan_versions where version = 1 and plan_id = (select id from public.billing_plans where key = 'free')) = 'retired'
  and public.t_dml(null, 'postgres', $q$update public.billing_plan_versions set price_minor = 1, currency = 'XTS' where version = 1 and plan_id = (select id from public.billing_plans where key = 'free')$q$) like 'ERR:%plan_version_immutable%'
  and public.t_dml(null, 'postgres', $q$delete from public.billing_plan_versions where version = 1 and plan_id = (select id from public.billing_plans where key = 'free')$q$) like 'ERR:%plan_version_immutable%'
  and public.t_dml(null, 'postgres', $q$update public.billing_plan_allowances set amount_per_period = 999 where plan_version_id = (select id from public.billing_plan_versions where version = 1 and plan_id = (select id from public.billing_plans where key = 'free'))$q$) like 'ERR:%plan_version_immutable%');
select public.t_chk('E07 new people now resolve to Free v2', (select version_id = (select id from public.billing_plan_versions where version = 2 and plan_id = (select id from public.billing_plans where key = 'free')) from public._billing_resolve(public.t_uid('carol@test'), now())));
select public.t_set('enf', public.t_adm($q$public.admin_billing_set_mode('enforce')$q$));
select public.t_chk('E08 enforce is allowed only now that units and allowances exist, and it is audited',
  public.t_get('enf') = '{"ok": true, "mode": "enforce"}'::jsonb and public.billing_mode() = 'enforce'
  and (select count(*) from public.billing_admin_audit where action = 'billing_mode_changed' and detail = '{"from": "shadow", "to": "enforce"}'::jsonb) = 1);

-- ===== A period opened in shadow (allowance unconfigured then) adopts the real allowance =====
select public.t_set('al1', public.t_res('alice@test', 'chat', 2, 'e09-key-000001'));
select public.t_chk('E09 enforce: a shadow period with nothing held adopts the new allowance and the new version',
  public.t_get('al1') ->> 'ok' = 'true' and (public.t_get('al1') ->> 'remaining')::int = 3
  and (select granted = 5 and reserved = 2 and consumed = 0 and shadow_units > 0 and plan_version_id = (select id from public.billing_plan_versions where version = 2 and plan_id = (select id from public.billing_plans where key = 'free')) from public.t_per('alice@test', 'chat')));
select public.t_set('al2', public.t_srv('usage_settle', format('%L::uuid, null', public.t_op('alice@test', 'e09-key-000001'))));
select public.t_chk('E10 settling moves the hold to consumed', (select reserved = 0 and consumed = 2 from public.t_per('alice@test', 'chat')) and public.t_get('al2') ->> 'mode' = 'enforce');

-- ===== Carol: the main enforce walk-through (chat allowance 5) =====
select public.t_set('c1', public.t_res('carol@test', 'chat', 2, 'k1-carol-0001'));
select public.t_set('c1s', public.t_srv('usage_settle', format('%L::uuid, null', public.t_op('carol@test', 'k1-carol-0001'))));
select public.t_chk('F01 reserve 2 then settle: consumed 2, nothing held, two ledger rows',
  public.t_get('c1') ->> 'ok' = 'true' and (public.t_get('c1') ->> 'remaining')::int = 3
  and (select reserved = 0 and consumed = 2 and granted = 5 from public.t_per('carol@test', 'chat'))
  and (select string_agg(kind, ',' order by id) from public.usage_ledger where user_id = public.t_uid('carol@test')) = 'reserve,settle');
select public.t_set('c2', public.t_res('carol@test', 'chat', 4, 'k2-carol-0001'));
select public.t_chk('F02 asking for more than remains is refused, leaves no operation and holds nothing',
  public.t_get('c2') ->> 'reason' = 'allowance_exceeded' and (public.t_get('c2') ->> 'remaining')::int = 3
  and public.t_op('carol@test', 'k2-carol-0001') is null and (select reserved = 0 and consumed = 2 from public.t_per('carol@test', 'chat')));
select public.t_set('c3', public.t_res('carol@test', 'chat', 3, 'k3-carol-0001'));
select public.t_set('c4', public.t_res('carol@test', 'chat', 1, 'k4-carol-0001'));
select public.t_chk('F03 the last unit is holdable, one more is refused',
  public.t_get('c3') ->> 'ok' = 'true' and (public.t_get('c3') ->> 'remaining')::int = 0 and public.t_get('c4') ->> 'reason' = 'allowance_exceeded' and (public.t_get('c4') ->> 'remaining')::int = 0
  and (select reserved = 3 and consumed = 2 from public.t_per('carol@test', 'chat')));
select public.t_set('c5', public.t_srv('usage_release', format('%L::uuid, ''provider_failed''', public.t_op('carol@test', 'k3-carol-0001'))));
select public.t_chk('F04 a failed request is released: nothing is charged and the allowance is back',
  public.t_get('c5') = '{"ok": true}'::jsonb and (select reserved = 0 and consumed = 2 from public.t_per('carol@test', 'chat'))
  and (select count(*) from public.usage_ledger where operation_id = public.t_op('carol@test', 'k3-carol-0001') and kind = 'release' and units = 3 and note = 'provider_failed') = 1
  and (select state from public.usage_operations where id = public.t_op('carol@test', 'k3-carol-0001')) = 'released');
select public.t_set('c6', public.t_res('carol@test', 'chat', 1, 'k2-carol-0001'));
select public.t_set('c6s', public.t_srv('usage_settle', format('%L::uuid, null', public.t_op('carol@test', 'k2-carol-0001'))));
select public.t_chk('F05 a key that was refused earlier can be used again once there is room', public.t_get('c6') ->> 'ok' = 'true' and (select consumed = 3 from public.t_per('carol@test', 'chat')));
select public.t_set('c7', public.t_res('carol@test', 'chat', 2, 'k5-carol-0001'));
select public.t_set('c7s', public.t_srv('usage_settle', format('%L::uuid, 1', public.t_op('carol@test', 'k5-carol-0001'))));
select public.t_chk('F06 settling less than was held charges only the used part and returns the rest',
  public.t_get('c7s') = '{"ok": true, "mode": "enforce", "settled_units": 1}'::jsonb and (select reserved = 0 and consumed = 4 from public.t_per('carol@test', 'chat'))
  and (select string_agg(kind || ':' || units, ',' order by id) from public.usage_ledger where operation_id = public.t_op('carol@test', 'k5-carol-0001')) = 'reserve:2,settle:1,release:1');
select public.t_set('c8', public.t_res('carol@test', 'chat', 1, 'k6-carol-0001'));
select public.t_set('c8a', public.t_srv('usage_settle', format('%L::uuid, 5', public.t_op('carol@test', 'k6-carol-0001'))));
select public.t_set('c8b', public.t_srv('usage_settle', format('%L::uuid, -1', public.t_op('carol@test', 'k6-carol-0001'))));
select public.t_chk('F07 settling more than was held, or a negative amount, is refused and the hold stays',
  public.t_err(public.t_get('c8a'), '%invalid_argument%') and public.t_err(public.t_get('c8b'), '%invalid_argument%')
  and (select reserved = 1 and consumed = 4 from public.t_per('carol@test', 'chat')) and (select state from public.usage_operations where id = public.t_op('carol@test', 'k6-carol-0001')) = 'reserved');
select public.t_set('c9', public.t_srv('usage_settle', format('%L::uuid, null', public.t_op('carol@test', 'k6-carol-0001'))));
select public.t_set('c9b', public.t_srv('usage_settle', format('%L::uuid, null', public.t_op('carol@test', 'k6-carol-0001'))));
select public.t_set('c9c', public.t_srv('usage_release', format('%L::uuid, ''late''', public.t_op('carol@test', 'k6-carol-0001'))));
select public.t_chk('F08 settling twice charges once, and a settled operation can not be released afterwards',
  public.t_get('c9') ->> 'settled_units' = '1' and public.t_get('c9b') ->> 'replay' = 'true' and public.t_get('c9c') ->> 'reason' = 'already_settled'
  and (select reserved = 0 and consumed = 5 from public.t_per('carol@test', 'chat'))
  and (select count(*) from public.usage_ledger where operation_id = public.t_op('carol@test', 'k6-carol-0001') and kind = 'settle') = 1);
select public.t_chk('F09 the allowance is now fully used', public.t_res('carol@test', 'chat', 1, 'k7-carol-0001') ->> 'reason' = 'allowance_exceeded'
  and (public.t_srv('billing_entitlement', format('%L::uuid, ''chat''', public.t_uid('carol@test')))) @> '{"allowance": 5, "used": 5, "remaining": 0, "plan": "free", "mode": "enforce", "policy_allowed": true, "unit": "message"}'::jsonb);

-- ===== Release, settle after release, idempotency =====
select public.t_set('i1', public.t_res('carol@test', 'image_generation', 1, 'img-k7-carol'));
select public.t_set('i1r', public.t_srv('usage_release', format('%L::uuid, ''failed''', public.t_op('carol@test', 'img-k7-carol'))));
select public.t_set('i1s', public.t_srv('usage_settle', format('%L::uuid, null', public.t_op('carol@test', 'img-k7-carol'))));
select public.t_set('i1rr', public.t_srv('usage_release', format('%L::uuid, ''failed''', public.t_op('carol@test', 'img-k7-carol'))));
select public.t_chk('F10 a released operation can not be settled, and a second release is a harmless replay',
  public.t_get('i1r') = '{"ok": true}'::jsonb and public.t_get('i1s') ->> 'reason' = 'operation_closed' and public.t_get('i1rr') ->> 'replay' = 'true'
  and (select reserved = 0 and consumed = 0 from public.t_per('carol@test', 'image_generation')));
select public.t_set('d1', public.t_res('carol@test', 'image_generation', 1, 'img-k8-carol'));
select public.t_set('d2', public.t_res('carol@test', 'image_generation', 1, 'img-k8-carol'));
select public.t_set('d3', public.t_res('carol@test', 'image_generation', 2, 'img-k8-carol'));
select public.t_set('d4', public.t_res('carol@test', 'voice', 1, 'img-k8-carol'));
select public.t_chk('F11 the same idempotency key twice holds once. Reusing it for something different is refused',
  public.t_get('d1') ->> 'ok' = 'true' and public.t_get('d2') ->> 'replay' = 'true' and public.t_get('d2') ->> 'operation_id' = public.t_get('d1') ->> 'operation_id'
  and public.t_get('d3') ->> 'reason' = 'idempotency_conflict' and public.t_get('d4') ->> 'reason' = 'idempotency_conflict'
  and (select reserved = 1 from public.t_per('carol@test', 'image_generation')) and (select count(*) from public.usage_operations where idempotency_key = 'img-k8-carol') = 1);
select public.t_set('d5', public.t_res('bob@test', 'image_generation', 1, 'img-k8-carol'));
select public.t_chk('F12 the same key used by a different person is a different operation', public.t_get('d5') ->> 'ok' = 'true' and public.t_get('d5') ->> 'replay' is null
  and (select count(*) from public.usage_operations where idempotency_key = 'img-k8-carol') = 2);
select public.t_srv('usage_release', format('%L::uuid, ''test_cleanup''', public.t_op('carol@test', 'img-k8-carol')));
select public.t_srv('usage_release', format('%L::uuid, ''test_cleanup''', public.t_op('bob@test', 'img-k8-carol')));
select public.t_chk('F13 settle or release of an unknown operation is reported, not guessed',
  public.t_srv('usage_settle', $q$gen_random_uuid(), null$q$) ->> 'reason' = 'unknown_operation' and public.t_srv('usage_release', $q$gen_random_uuid(), 'failed'$q$) ->> 'reason' = 'unknown_operation');
select public.t_chk('F14 a release reason must be a short lowercase word', public.t_err(public.t_srv('usage_release', format('%L::uuid, ''Bad Reason With Spaces''', public.t_op('carol@test', 'img-k8-carol'))), '%invalid_argument%'));

-- ===== Expired holds =====
select public.t_set('x1', public.t_res('carol@test', 'image_generation', 1, 'img-k9-carol', 10));
select public.t_set('x2', public.t_res('carol@test', 'image_generation', 1, 'img-k10-carol', 600));
update public.usage_operations set expires_at = now() - interval '1 minute' where user_id = public.t_uid('carol@test') and idempotency_key = 'img-k9-carol';
select public.t_set('x3', public.t_srv('usage_expire_stale', '100'));
select public.t_chk('F15 cleanup expires only the stale hold and gives its allowance back',
  public.t_get('x3') = '1'::jsonb and (select state from public.usage_operations where id = public.t_op('carol@test', 'img-k9-carol')) = 'expired'
  and (select state from public.usage_operations where id = public.t_op('carol@test', 'img-k10-carol')) = 'reserved'
  and (select reserved = 1 and consumed = 0 from public.t_per('carol@test', 'image_generation'))
  and (select count(*) from public.usage_ledger where operation_id = public.t_op('carol@test', 'img-k9-carol') and kind = 'expire' and units = 1) = 1);
select public.t_set('x4', public.t_srv('usage_settle', format('%L::uuid, null', public.t_op('carol@test', 'img-k9-carol'))));
select public.t_set('x5', public.t_srv('usage_release', format('%L::uuid, ''late''', public.t_op('carol@test', 'img-k9-carol'))));
select public.t_set('x6', public.t_res('carol@test', 'image_generation', 1, 'img-k9-carol'));
select public.t_set('x7', public.t_srv('usage_expire_stale', '100'));
select public.t_chk('F16 an expired operation can not be settled, released or reused, and a second cleanup does nothing',
  public.t_get('x4') ->> 'reason' = 'operation_closed' and public.t_get('x5') ->> 'reason' = 'operation_closed' and public.t_get('x6') ->> 'reason' = 'operation_closed'
  and public.t_get('x7') = '0'::jsonb and (select reserved = 1 and consumed = 0 from public.t_per('carol@test', 'image_generation')));
select public.t_srv('usage_release', format('%L::uuid, ''test_cleanup''', public.t_op('carol@test', 'img-k10-carol')));
select public.t_chk('F17 cleanup arguments are validated', public.t_err(public.t_srv('usage_expire_stale', '0'), '%invalid_argument%') and public.t_err(public.t_srv('usage_expire_stale', '5000'), '%invalid_argument%'));

-- ===== Database level guards =====
select public.t_chk('F18 the database itself refuses reserved + consumed above the allowance',
  public.t_dml(null, 'postgres', format('update public.usage_periods set reserved = granted + 1 where id = %L', (select id from public.t_per('carol@test', 'chat')))) like 'ERR:%check%'
  and public.t_dml(null, 'postgres', format('update public.usage_periods set consumed = -1 where id = %L', (select id from public.t_per('carol@test', 'chat')))) like 'ERR:%');
select public.t_chk('F19 the ledger can not be updated, deleted or truncated, even by the database owner',
  public.t_dml(null, 'postgres', 'update public.usage_ledger set units = units + 1') like 'ERR:%append_only%'
  and public.t_dml(null, 'postgres', 'delete from public.usage_ledger') like 'ERR:%append_only%'
  and public.t_dml(null, 'postgres', 'truncate public.usage_ledger') like 'ERR:%append_only%');
select public.t_chk('F20 the admin audit log is append only too',
  public.t_dml(null, 'postgres', $q$update public.billing_admin_audit set action = 'x'$q$) like 'ERR:%append_only%'
  and public.t_dml(null, 'postgres', 'delete from public.billing_admin_audit') like 'ERR:%append_only%'
  and public.t_dml(null, 'postgres', 'truncate public.billing_admin_audit') like 'ERR:%append_only%');
select public.t_chk('F21 billing records hold no conversation text: no prompt, message, content or body columns exist',
  (select count(*) from information_schema.columns where table_schema = 'public'
     and table_name in ('usage_periods','usage_operations','usage_ledger','provider_usage','billing_subscriptions','billing_admin_audit')
     and (column_name ~* '(prompt|message|content|body|text|transcript|output|response)')) = 0);
select public.t_chk('F22 the argument rules keep payloads small: keys are short slugs, quantities are numbers only',
  public.t_err(public.t_srv('provider_usage_record', $q$'internal', 'maintenance', null, 'groq', 'openai/gpt-oss-120b', '{"prompt":"hello there"}'::jsonb, 200, 'ok'$q$), '%invalid_argument%')
  and public.t_err(public.t_srv('provider_usage_record', $q$'internal', 'maintenance', null, 'groq', 'openai/gpt-oss-120b', '{"request":"one"}'::jsonb, 200, 'ok'$q$), '%invalid_argument%')
  and public.t_err(public.t_srv('provider_usage_record', $q$'internal', 'maintenance', null, 'groq', 'openai/gpt-oss-120b', '{"request":-1}'::jsonb, 200, 'ok'$q$), '%invalid_argument%'));
