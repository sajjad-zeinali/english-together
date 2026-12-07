-- English Together MVP — Study Room RPC ACL correction.
-- Apply AFTER 0008_study_from_plan.sql.
--
-- Supabase default privileges can grant EXECUTE directly to anon and
-- service_role when a function is created. REVOKE ... FROM PUBLIC alone does
-- not remove those direct role grants. This migration restates the intended
-- ACL for the ten Study Room RPC signatures without changing any function
-- definition, ownership, SECURITY DEFINER setting or search_path.
--
-- Intended final policy per signature:
--   postgres      owner access retained (implicit, not granted or revoked here)
--   authenticated EXECUTE allowed
--   anon          EXECUTE denied
--   service_role  EXECUTE denied
--   PUBLIC        EXECUTE denied
--
-- Idempotent: REVOKE/GRANT are safe to repeat.

-- 1) study_session_start() — legacy zero-argument wrapper
revoke all on function public.study_session_start() from PUBLIC, anon, service_role;
grant execute on function public.study_session_start() to authenticated;

-- 2) study_session_start(uuid) — plan-aware start
revoke all on function public.study_session_start(uuid) from PUBLIC, anon, service_role;
grant execute on function public.study_session_start(uuid) to authenticated;

-- 3) study_session_save(uuid, text, text, date) — legacy four-argument wrapper
revoke all on function public.study_session_save(uuid, text, text, date) from PUBLIC, anon, service_role;
grant execute on function public.study_session_save(uuid, text, text, date) to authenticated;

-- 4) study_session_save(uuid, text, text, date, integer, boolean) — six-argument save
revoke all on function public.study_session_save(uuid, text, text, date, integer, boolean) from PUBLIC, anon, service_role;
grant execute on function public.study_session_save(uuid, text, text, date, integer, boolean) to authenticated;

-- 5) study_session_stop(uuid)
revoke all on function public.study_session_stop(uuid) from PUBLIC, anon, service_role;
grant execute on function public.study_session_stop(uuid) to authenticated;

-- 6) study_session_recover()
revoke all on function public.study_session_recover() from PUBLIC, anon, service_role;
grant execute on function public.study_session_recover() to authenticated;

-- 7) study_session_pause(uuid)
revoke all on function public.study_session_pause(uuid) from PUBLIC, anon, service_role;
grant execute on function public.study_session_pause(uuid) to authenticated;

-- 8) study_session_resume(uuid)
revoke all on function public.study_session_resume(uuid) from PUBLIC, anon, service_role;
grant execute on function public.study_session_resume(uuid) to authenticated;

-- 9) study_session_cancel(uuid)
revoke all on function public.study_session_cancel(uuid) from PUBLIC, anon, service_role;
grant execute on function public.study_session_cancel(uuid) to authenticated;

-- 10) study_server_now()
revoke all on function public.study_server_now() from PUBLIC, anon, service_role;
grant execute on function public.study_server_now() to authenticated;

-- Make PostgREST pick up the changed privileges immediately.
notify pgrst, 'reload schema';
