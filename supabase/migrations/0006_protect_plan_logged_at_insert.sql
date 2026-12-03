-- English Together MVP — close the INSERT-time logged_at hole on planned sessions.
-- Apply AFTER 0003_planned_session_logging.sql (and after 0004/0005 when present).
-- Additive and safe to re-run: it creates one function and one trigger. No
-- existing row is read, rewritten, deleted or deduplicated by this migration.
--
-- Invariant: public.planned_sessions.logged_at is database-controlled. It is
-- set exactly once by the trusted SECURITY DEFINER claim inside
-- public.validate_activity_plan_link(), which performs an UPDATE on the plan
-- while its transaction-local flag is set. Migration 0003 already protects that
-- UPDATE path (trigger plus column-level grants). The remaining gap is that an
-- authenticated client can INSERT its own plan with logged_at already set,
-- bypassing the claim flow. This migration closes that INSERT path only.
--
-- It deliberately does not touch protect_logged_plan(), the UPDATE trigger,
-- RLS policies, grants, ownership checks, or the plan-logging RPC flow.

create or replace function public.protect_logged_plan_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- A fresh plan starts unlogged. Only the trusted UPDATE claim may later set
  -- logged_at; a client-supplied non-NULL value on INSERT is always rejected.
  if new.logged_at is not null then
    raise exception 'The logged state of a planned session cannot be set on insert.';
  end if;

  return new;
end;
$$;

drop trigger if exists planned_sessions_protect_logged_insert on public.planned_sessions;
create trigger planned_sessions_protect_logged_insert
  before insert on public.planned_sessions
  for each row execute function public.protect_logged_plan_insert();

-- Trigger functions follow the existing 0001/0003 convention: no public access.
revoke all on function public.protect_logged_plan_insert() from public;

-- Make PostgREST pick up the new trigger function immediately.
notify pgrst, 'reload schema';
