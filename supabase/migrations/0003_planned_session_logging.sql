-- English Together MVP — durable, one-time logging of planned sessions.
-- Apply AFTER 0001_initial_schema.sql and 0002_profile_backfill_and_repair.sql.
-- Additive and safe on a live database: no existing row is read, rewritten,
-- deleted or deduplicated. Safe to re-run (guards on column/index/triggers).
--
-- Apply this migration BEFORE deploying the frontend that sends
-- activities.planned_session_id.
--
-- Durability model: planned_sessions.logged_at is the authoritative record of
-- a successful logging. It lives on the plan, not on the activity, so it
-- survives deletion or unlinking of the activity. The partial unique index on
-- activities.planned_session_id remains as an additional concurrency guard.

-- 1) Durable logged state on the plan. NULL = never logged. No backfill:
--    existing plans (including manually completed ones) keep their behaviour
--    and may be logged once.
alter table public.planned_sessions
  add column if not exists logged_at timestamptz;

-- 2) Nullable link on the activity. NULL means an independent activity, which
--    remains completely unrestricted (identical titles/dates are allowed).
alter table public.activities
  add column if not exists planned_session_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'activities_planned_session_fkey'
  ) then
    alter table public.activities
      add constraint activities_planned_session_fkey
      foreign key (planned_session_id) references public.planned_sessions(id)
      on delete set null; -- deleting a plan never deletes its activity
  end if;
end $$;

-- 3) Extra concurrency safeguard. PostgreSQL permits many NULLs in a unique
--    index, so independent activities are unaffected.
create unique index if not exists activities_one_per_planned_session
  on public.activities (planned_session_id)
  where planned_session_id is not null;

-- 4) Ownership, one-time claim, and immutable link.
--    SECURITY DEFINER avoids RLS recursion; every identity decision is made
--    explicitly from auth.uid(). All objects are schema-qualified and the
--    search_path is fixed so no caller-controlled object can be substituted.
create or replace function public.validate_activity_plan_link()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
  v_logged_at timestamptz;
begin
  if tg_op = 'INSERT' then
    if new.planned_session_id is null then
      return new; -- independent activity: no plan to claim
    end if;

    if new.user_id is null or new.user_id <> auth.uid() then
      raise exception 'You can only log your own planned sessions.';
    end if;

    -- Lock the plan row so simultaneous log attempts serialize. A plain
    -- SELECT followed by UPDATE without this lock would allow both to claim.
    select p.user_id, p.logged_at
      into v_owner, v_logged_at
      from public.planned_sessions p
      where p.id = new.planned_session_id
      for update;

    if not found then
      raise exception 'Planned session not found or not owned by you.';
    end if;
    if v_owner is null or v_owner <> new.user_id then
      raise exception 'Planned session not found or not owned by you.';
    end if;
    if v_logged_at is not null then
      raise exception 'This planned session has already been logged.';
    end if;

    -- Conditional UPDATE under the lock. The timestamp is stored on the plan,
    -- so it survives activity deletion/unlinking. If the insert later fails,
    -- this update rolls back in the same transaction.
    --
    -- The transaction-local flag is the ONLY way protect_logged_plan() will
    -- allow a NULL -> timestamp transition. It is set here by this SECURITY
    -- DEFINER function, which is not executable by authenticated users, and
    -- it is cleared immediately after the claim. PostgREST cannot call
    -- pg_catalog.set_config, and column privileges below independently forbid
    -- ordinary users from writing logged_at at all.
    perform set_config('et.internal_log_claim', 'on', true);

    update public.planned_sessions p
       set logged_at = now(),
           completed = true
     where p.id = new.planned_session_id
       and p.logged_at is null;

    perform set_config('et.internal_log_claim', '', true);

    if not found then
      raise exception 'This planned session has already been logged.';
    end if;

    return new;
  end if;

  -- UPDATE: the link and ownership are immutable after insertion. The only
  -- permitted change to the link is PostgreSQL's ON DELETE SET NULL, which
  -- fires when the referenced plan itself is deleted (so the plan no longer
  -- exists). No ordinary user UPDATE can unlink or relink an activity.
  if new.user_id is distinct from old.user_id then
    raise exception 'Activity ownership cannot be changed.';
  end if;

  if new.planned_session_id is distinct from old.planned_session_id then
    if new.planned_session_id is null
       and old.planned_session_id is not null
       and not exists (
         select 1 from public.planned_sessions p
         where p.id = old.planned_session_id
       ) then
      return new; -- referential action from deleting the plan
    end if;
    raise exception 'The planned-session link cannot be changed after logging.';
  end if;

  return new;
end;
$$;

drop trigger if exists activities_validate_plan_link on public.activities;
create trigger activities_validate_plan_link
  before insert or update of planned_session_id, user_id on public.activities
  for each row execute function public.validate_activity_plan_link();

-- 5) Protect the durable state on the plan. A NULL -> timestamp transition is
--    legal ONLY while the trusted claim function's transaction-local flag is
--    set; after that, logged_at can never be cleared or changed and the plan
--    can never be reopened. Checking logged_at (not the existence of an
--    activity) closes the delete/unlink loophole.
create or replace function public.protect_logged_plan()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.logged_at is distinct from old.logged_at then
    if coalesce(current_setting('et.internal_log_claim', true), '') <> 'on' then
      raise exception 'The logged state of a planned session cannot be changed.';
    end if;
    if old.logged_at is not null then
      raise exception 'The logged state of a planned session cannot be changed.';
    end if;
  end if;

  if old.logged_at is not null and new.completed = false then
    raise exception 'This planned session has been logged and cannot be reopened.';
  end if;

  return new;
end;
$$;

drop trigger if exists planned_sessions_protect_logged on public.planned_sessions;
create trigger planned_sessions_protect_logged
  before update of logged_at, completed on public.planned_sessions
  for each row execute function public.protect_logged_plan();

-- 6) Remove the superseded draft triggers/functions if an earlier copy of
--    this not-yet-applied migration was ever run. They are not needed now:
--    the BEFORE INSERT claim marks completion atomically.
drop trigger if exists activities_mark_plan_logged on public.activities;
drop trigger if exists planned_sessions_protect_logged_completion on public.planned_sessions;
drop function if exists public.mark_planned_session_logged();
drop function if exists public.protect_logged_plan_completion();

-- 7) Column-level defence in depth. 0001 granted table-wide UPDATE on
--    planned_sessions; replace it with exactly the columns the app writes.
--    An ordinary authenticated UPDATE that mentions logged_at is rejected by
--    PostgreSQL before any trigger runs, so it cannot be used to claim a plan.
--    The SECURITY DEFINER claim runs as the function owner and is unaffected.
revoke update on public.planned_sessions from authenticated;
revoke update (logged_at) on public.planned_sessions from authenticated;
grant update (skill, title, duration_minutes, planned_date, completed)
  on public.planned_sessions to authenticated;

-- Trigger functions follow the existing 0001 convention: no public access.
revoke all on function public.validate_activity_plan_link() from public;
revoke all on function public.protect_logged_plan() from public;

-- Make PostgREST pick up the new column and the changed privileges immediately.
notify pgrst, 'reload schema';
