-- English Together MVP — reconcile a Planned Session when a linked Activity is deleted.
-- Apply AFTER 0009_study_room_rpc_acl.sql.
--
-- NOT applied to Production by this repository change. Apply it through the
-- normal database release process, BEFORE deploying a client that expects
-- activities.marks_plan_completed.
--
-- Root cause: the insert-time claim in validate_activity_plan_link() (0003/0008)
-- is the only path that writes planned_sessions.logged_at/completed. Deleting
-- the Activity that made that claim left the plan permanently logged, and
-- protect_logged_plan() (0003) deliberately forbids clearing logged_at. This
-- migration replaces that flag-based protection with a deferred constraint
-- validated from committed rows: custom GUCs are settable by any client and
-- are therefore not an authorization boundary.
-- Cumulative minutes are already derived from the remaining Activities in
-- planProgress.ts; no stored total needs reconciling here.
--
-- The existing schema cannot tell which of several linked Activities made the
-- Yes decision: both Yes and No Activities carry the same planned_session_id.
-- This migration adds the minimal durable per-Activity mark, backfills it from
-- the existing claim invariant, and lets a database-only AFTER DELETE trigger
-- derive the parent plan's state from the remaining marks.
--
-- Idempotent: the column, functions and trigger are guarded; the backfill only
-- touches rows that are still unmarked, so a re-run changes nothing. No RLS
-- policy, ownership check, unique index or grant is broadened.

-- ---------------------------------------------------------------------------
-- 1) Durable, explicit completion decision on the Activity
-- ---------------------------------------------------------------------------

alter table public.activities
  add column if not exists marks_plan_completed boolean not null default false;

-- The claim sets logged_at = now() inside the SAME transaction that inserts the
-- completion-marking Activity, and created_at defaults to now() as well. Their
-- timestamps are therefore identical for every row claimed through the
-- supported application paths. Independent/"No" Activities are in different
-- transactions and are left unmarked. The guard makes this backfill idempotent.
update public.activities a
   set marks_plan_completed = true
  from public.planned_sessions p
 where a.planned_session_id = p.id
   and p.logged_at is not null
   and a.created_at = p.logged_at
   and a.marks_plan_completed = false;

-- ---------------------------------------------------------------------------
-- 2) The claim paths record the decision; the link stays immutable
-- ---------------------------------------------------------------------------

create or replace function public.validate_activity_plan_link()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner     uuid;
  v_logged_at timestamptz;
begin
  if tg_op = 'INSERT' then
    if new.planned_session_id is null then
      -- Independent/manual activity: no plan to claim.
      new.marks_plan_completed := false;
      return new;
    end if;

    if new.user_id is null or new.user_id <> auth.uid() then
      raise exception 'You can only log your own planned sessions.';
    end if;

    -- Serializes with another manual log, with Study Room Save Yes/No and with
    -- a concurrent deletion reconciliation. The row lock is held until commit.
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

    -- Set only by the SECURITY DEFINER Study Room save RPC for the explicit
    -- "No — Keep the planned session open" decision. The activity still counts
    -- toward cumulative time, but it never claims or completes the plan.
    if coalesce(current_setting('et.internal_study_no_claim', true), '') = 'on' then
      new.marks_plan_completed := false;
      return new;
    end if;

    -- Mark the Activity before claiming so a later deletion can tell which
    -- remaining row represented this decision. No transaction-local flag is
    -- set: the deferred constraint added below validates the claim from the
    -- actual rows present at commit, which an SQL client cannot forge.
    new.marks_plan_completed := true;

    update public.planned_sessions p
       set logged_at = now(),
           completed = true
     where p.id = new.planned_session_id
       and p.logged_at is null;

    if not found then
      raise exception 'This planned session has already been logged.';
    end if;

    return new;
  end if;

  -- UPDATE: the link, ownership and the recorded decision are immutable after
  -- insertion. The only permitted link change is PostgreSQL's ON DELETE SET
  -- NULL when the referenced plan itself is deleted.
  if new.user_id is distinct from old.user_id then
    raise exception 'Activity ownership cannot be changed.';
  end if;

  if new.marks_plan_completed is distinct from old.marks_plan_completed then
    raise exception 'The completion decision cannot be changed after logging.';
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
  before insert or update of planned_session_id, user_id, marks_plan_completed on public.activities
  for each row execute function public.validate_activity_plan_link();

-- ---------------------------------------------------------------------------
-- 3) Data-driven protection (replaces the forgeable transaction-local GUC)
-- ---------------------------------------------------------------------------
-- The previous protect_logged_plan() trusted current_setting() flags. Any
-- authenticated client can call set_config() on custom GUCs, so those flags
-- are NOT a privilege boundary: a client could set the reconcile flag and
-- reopen a logged plan by writing `completed = false` directly.
--
-- Validation is now derived from committed data at commit time. A deferred
-- constraint trigger cannot be satisfied by setting a session variable: the
-- only durable proof of a claim is a remaining Activity carrying the mark,
-- and the only way to create that mark is the trusted insert paths below.
-- logged_at remains unreachable to ordinary clients through column grants
-- (0003) and the INSERT-time protection (0006); both are kept unchanged.

create or replace function public.enforce_planned_session_logged_state()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_logged_at timestamptz;
  v_completed boolean;
  v_owner     uuid;
begin
  -- One transaction can queue several deferred events for the same row (for
  -- example a claim followed by a deletion). Always inspect the CURRENT row
  -- state at commit: an earlier event's NEW record is otherwise stale and
  -- could reject a transaction whose final state is fully consistent.
  select p.logged_at, p.completed, p.user_id
    into v_logged_at, v_completed, v_owner
    from public.planned_sessions p
   where p.id = new.id;

  if not found then
    return null; -- the plan was deleted later in the same transaction
  end if;

  if v_logged_at is not null then
    if v_completed is not true then
      raise exception 'This planned session has been logged and cannot be reopened.';
    end if;
    if not exists (
      select 1
        from public.activities a
       where a.planned_session_id = new.id
         and a.user_id = v_owner
         and a.marks_plan_completed
    ) then
      raise exception 'A logged planned session must have a completion-marking Activity.';
    end if;
  elsif exists (
    select 1
      from public.activities a
     where a.planned_session_id = new.id
       and a.user_id = v_owner
       and a.marks_plan_completed
  ) then
    raise exception 'A completion-marking Activity requires a logged planned session.';
  end if;

  return null;
end;
$$;

drop trigger if exists planned_sessions_protect_logged on public.planned_sessions;
drop function if exists public.protect_logged_plan();

drop trigger if exists planned_sessions_logged_consistent on public.planned_sessions;

create constraint trigger planned_sessions_logged_consistent
  after update of logged_at, completed on public.planned_sessions
  deferrable initially deferred
  for each row execute function public.enforce_planned_session_logged_state();

-- ---------------------------------------------------------------------------
-- 4) Deletion reconciliation (database-enforced, every supported path)
-- ---------------------------------------------------------------------------

create or replace function public.reconcile_planned_session_after_activity_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_plan_id       uuid;
  v_has_completion boolean;
begin
  if old.planned_session_id is null then
    return null; -- an independent/manual activity has no parent plan
  end if;

  -- Lock the parent so concurrent deletes, saves and manual logs serialize.
  -- The ownership condition also guarantees this SECURITY DEFINER function can
  -- never touch another user's planned session, even when called by a role
  -- that bypasses RLS.
  select p.id
    into v_plan_id
    from public.planned_sessions p
   where p.id = old.planned_session_id
     and p.user_id = old.user_id
   for update;

  if not found then
    return null; -- the plan itself was already deleted
  end if;

  select exists (
    select 1
      from public.activities a
     where a.planned_session_id = old.planned_session_id
       and a.user_id = old.user_id
       and a.marks_plan_completed
  ) into v_has_completion;

  if v_has_completion then
    -- A valid Yes decision remains: keep logged_at/completed untouched.
    return null;
  end if;

  -- No completion-marking Activity remains. Clear the stale claim and close
  -- the plan. Remaining linked Activities (their duration and other fields)
  -- are untouched, so cumulative time still comes from the remaining rows.
  -- The deferred constraint validates this transition at commit from the same
  -- rows; no session variable or client-settable signal is involved.
  update public.planned_sessions p
     set logged_at = null,
         completed = false
   where p.id = old.planned_session_id
     and p.user_id = old.user_id
     and p.logged_at is not null;

  return null;
end;
$$;

drop trigger if exists activities_reconcile_planned_session on public.activities;
create trigger activities_reconcile_planned_session
  after delete on public.activities
  for each row execute function public.reconcile_planned_session_after_activity_delete();

-- ---------------------------------------------------------------------------
-- 5) Privileges / PostgREST schema refresh
-- ---------------------------------------------------------------------------
-- 0004 grants INSERT/UPDATE only on a fixed column list, so authenticated
-- clients can read marks_plan_completed but cannot insert or update it. RLS
-- and the unique activities_one_per_study_session index are unchanged.

revoke all on function public.validate_activity_plan_link() from public;
revoke all on function public.enforce_planned_session_logged_state() from public;
revoke all on function public.reconcile_planned_session_after_activity_delete() from public;

notify pgrst, 'reload schema';
