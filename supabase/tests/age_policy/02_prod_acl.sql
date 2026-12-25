-- Makes the starting privileges of scheduler_context match the live production function (read-only query of
-- 2026-12-24): owner postgres, no PUBLIC execute, execute for anon, authenticated and service_role only (plus the owner).
-- The harness then proves that the two earlier migrations and migration 20261224120000 all leave them unchanged (check M16).
revoke all on function public.scheduler_context(text, uuid) from public;
grant execute on function public.scheduler_context(text, uuid) to anon, authenticated, service_role;
