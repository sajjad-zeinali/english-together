-- English Together MVP — Study from My Plan.
-- Apply AFTER 0007_study_session_pause.sql. Additive except for one deliberate
-- index relaxation: activities_one_per_planned_session is replaced by a
-- non-unique index so multiple saved Activities may reference one plan.
-- No existing row is read, rewritten or deleted by this migration itself.
--
-- Apply this migration BEFORE deploying the frontend that calls
-- study_session_start(uuid) / the extended study_session_save(...).
--
-- Durability model is unchanged: planned_sessions.logged_at is the
-- authoritative one-time logging marker. validate_activity_plan_link() still
-- locks the plan row FOR UPDATE before reading logged_at, so the lock (not the
-- dropped unique index) serializes concurrent manual logs. Study Room saves
-- reuse that same claim for "Yes" and use a transaction-local no-claim flag
-- for "No", keeping the plan open and logged_at NULL.

-- ---------------------------------------------------------------------------
-- 1) Link a Study Room session to a planned session
-- ---------------------------------------------------------------------------

alter table public.study_sessions
  add column if not exists planned_session_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'study_sessions_planned_session_fkey'
  ) then
    alter table public.study_sessions
      add constraint study_sessions_planned_session_fkey
      foreign key (planned_session_id) references public.planned_sessions(id)
      on delete set null; -- deleting a plan never deletes its study session
  end if;
end $$;

create index if not exists study_sessions_plan_idx
  on public.study_sessions (planned_session_id)
  where planned_session_id is not null;

-- ---------------------------------------------------------------------------
-- 2) Allow multiple Activities per plan; keep one per Study Room session
-- ---------------------------------------------------------------------------

drop index if exists public.activities_one_per_planned_session;

-- Supports cumulative progress without weakening the one-session guard below.
create index if not exists activities_planned_session_progress_idx
  on public.activities (planned_session_id)
  where planned_session_id is not null;

-- activities_one_per_study_session (0004) is intentionally kept unchanged.

-- ---------------------------------------------------------------------------
-- 3) Trigger: keep all validation, add the Study Room "No" path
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
      return new; -- independent/manual activity: no plan to claim
    end if;

    if new.user_id is null or new.user_id <> auth.uid() then
      raise exception 'You can only log your own planned sessions.';
    end if;

    -- Serializes with another manual log and with Study Room Save Yes/No.
    -- The row lock is held until transaction completion.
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
    -- "No — Keep the planned session open" decision. Every ownership and
    -- logged_at check above still applies. PostgREST cannot call set_config.
    if coalesce(current_setting('et.internal_study_no_claim', true), '') = 'on' then
      return new;
    end if;

    -- The transaction-local flag is the ONLY way protect_logged_plan() allows
    -- a NULL -> timestamp transition. The conditional UPDATE under the lock
    -- marks completion atomically with this Activity insert.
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
  -- fires when the referenced plan itself is deleted.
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

-- ---------------------------------------------------------------------------
-- 4) Start (idempotent, with strict plan-id matching)
-- ---------------------------------------------------------------------------

create or replace function public.study_session_start(p_planned_session_id uuid)
returns public.study_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_workspace uuid;
  v_row       public.study_sessions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;

  select public.current_workspace_id() into v_workspace;
  if v_workspace is null then
    raise exception 'Create or join a workspace first.';
  end if;
  if not public.is_workspace_member(v_workspace) then
    raise exception 'Not a member of this workspace.';
  end if;

  -- Any of the user's unlogged plans is eligible: past, today, future, and
  -- regardless of the independent `completed` checklist flag.
  if p_planned_session_id is not null then
    perform 1
      from public.planned_sessions p
     where p.id = p_planned_session_id
       and p.user_id = auth.uid()
       and p.logged_at is null;
    if not found then
      raise exception 'Planned session not found, already logged, or not owned by you.';
    end if;
  end if;

  select * into v_row
    from public.study_sessions s
   where s.user_id = auth.uid()
     and s.ended_at is null;
  if found then
    if v_row.planned_session_id is distinct from p_planned_session_id then
      raise exception 'Another study session is already running. Finish it before starting a different one.';
    end if;
    return v_row; -- same plan, or both NULL: legitimate duplicate click/retry
  end if;

  -- An active session has saved_at NULL too, so reaching this point means a
  -- completed-but-unsaved session exists. Do not hide it behind a new session.
  if exists (
    select 1 from public.study_sessions s
     where s.user_id = auth.uid() and s.saved_at is null
  ) then
    raise exception 'Save your previous study session before starting a new one.';
  end if;

  begin
    insert into public.study_sessions
      (workspace_id, user_id, started_at, running_since, planned_session_id)
    values
      (v_workspace, auth.uid(), now(), now(), p_planned_session_id)
    returning * into v_row;
  exception when unique_violation then
    -- A concurrent Start won the partial-index race: adopt its session only
    -- if it is the same plan (or the same free study) that was requested.
    select * into v_row
      from public.study_sessions s
     where s.user_id = auth.uid()
       and s.ended_at is null;
    if found then
      if v_row.planned_session_id is distinct from p_planned_session_id then
        raise exception 'Another study session is already running. Finish it before starting a different one.';
      end if;
      return v_row;
    end if;
    -- The winner may already have been stopped: still one unresolved session.
    raise exception 'Save your previous study session before starting a new one.';
  end;

  return v_row;
end $$;

-- ---------------------------------------------------------------------------
-- 5) Save (atomic, idempotent, explicit completion decision, editable duration)
-- ---------------------------------------------------------------------------

create or replace function public.study_session_save(
  p_session_id       uuid,
  p_title            text,
  p_skill            text,
  p_activity_date    date,
  p_duration_minutes integer,
  p_mark_completed   boolean
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session     public.study_sessions%rowtype;
  v_plan        public.planned_sessions%rowtype;
  v_activity_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;
  if p_skill is null or p_skill not in ('reading', 'listening', 'speaking', 'writing') then
    raise exception 'Choose a valid skill.';
  end if;
  if p_title is null or char_length(trim(p_title)) = 0 then
    raise exception 'Enter a study title.';
  end if;
  if p_activity_date is null then
    raise exception 'Choose an activity date.';
  end if;
  if p_duration_minutes is null or p_duration_minutes <= 0 then
    raise exception 'Choose a positive study duration.';
  end if;
  -- No default and no implicit choice: both free study and plan-linked saves
  -- must send an explicit boolean.
  if p_mark_completed is null then
    raise exception 'Choose whether to mark the planned session as completed.';
  end if;

  select * into v_session
    from public.study_sessions s
   where s.id = p_session_id
     and s.user_id = auth.uid()
   for update;
  if not found then
    raise exception 'Study session not found.';
  end if;

  if v_session.workspace_id is null
     or v_session.workspace_id <> public.current_workspace_id()
     or not public.is_workspace_member(v_session.workspace_id) then
    raise exception 'Not a member of this workspace.';
  end if;

  if v_session.saved_at is not null then
    -- Retry, double click, or second device. NULL is legitimate when the user
    -- deleted the activity from the Activity Log; no new row is created and
    -- no duration or completion decision is applied a second time.
    select a.id into v_activity_id
      from public.activities a
     where a.study_session_id = p_session_id;
    return v_activity_id;
  end if;
  if v_session.ended_at is null then
    raise exception 'Finish the session before saving it.';
  end if;
  if v_session.duration_minutes is null or v_session.duration_minutes <= 0 then
    raise exception 'This session has no final duration.';
  end if;

  perform set_config('et.internal_study_save', 'on', true);

  if v_session.planned_session_id is not null then
    -- Lock the plan as well: this serializes with manual logging and with a
    -- concurrent save, and closes the gap between selection and save.
    select * into v_plan
      from public.planned_sessions p
     where p.id = v_session.planned_session_id
     for update;
    if not found
       or v_plan.user_id is null
       or v_plan.user_id <> auth.uid()
       or v_plan.logged_at is not null then
      raise exception 'This planned session has already been logged or is no longer available.';
    end if;

    if p_mark_completed then
      -- The plan trigger's existing SECURITY DEFINER claim sets completed=true
      -- and logged_at=now() in this same transaction.
      insert into public.activities
        (user_id, skill, title, duration_minutes, activity_date, planned_session_id, study_session_id)
      values
        (auth.uid(), p_skill, trim(p_title), p_duration_minutes,
         p_activity_date, v_session.planned_session_id, p_session_id)
      returning id into v_activity_id;
    else
      -- Keep the plan open: the trigger still validates ownership and locks,
      -- but skips the claim. completed=false is applied atomically below.
      perform set_config('et.internal_study_no_claim', 'on', true);
      insert into public.activities
        (user_id, skill, title, duration_minutes, activity_date, planned_session_id, study_session_id)
      values
        (auth.uid(), p_skill, trim(p_title), p_duration_minutes,
         p_activity_date, v_session.planned_session_id, p_session_id)
      returning id into v_activity_id;
      perform set_config('et.internal_study_no_claim', '', true);

      update public.planned_sessions p
         set completed = false
       where p.id = v_session.planned_session_id
         and p.logged_at is null;
      if not found then
        raise exception 'This planned session has already been logged.';
      end if;
    end if;
  else
    if p_mark_completed then
      raise exception 'No planned session is linked to this study session.';
    end if;
    insert into public.activities
      (user_id, skill, title, duration_minutes, activity_date, study_session_id)
    values
      (auth.uid(), p_skill, trim(p_title), p_duration_minutes,
       p_activity_date, p_session_id)
    returning id into v_activity_id;
  end if;

  perform set_config('et.internal_study_save', '', true);

  -- The user-confirmed duration is now authoritative in both session columns
  -- and the Activity. Explicit bigint cast: integer * integer would overflow
  -- before assignment for very large (but valid) minute values.
  update public.study_sessions s
     set saved_at         = now(),
         title            = trim(p_title),
         skill            = p_skill,
         activity_date    = p_activity_date,
         duration_seconds = (p_duration_minutes::bigint * 60::bigint),
         duration_minutes = p_duration_minutes
   where s.id = p_session_id;

  return v_activity_id;
end $$;

-- ---------------------------------------------------------------------------
-- 6) Privileges / PostgREST schema refresh
-- ---------------------------------------------------------------------------

revoke all on function public.validate_activity_plan_link() from public;

-- Dropping the superseded signatures also drops their grants; this keeps a
-- re-run of this migration safe after the first application.
drop function if exists public.study_session_start();
drop function if exists public.study_session_save(uuid, text, text, date);

revoke all on function public.study_session_start(uuid) from public;
revoke all on function public.study_session_save(uuid, text, text, date, integer, boolean) from public;

grant execute on function public.study_session_start(uuid) to authenticated;
grant execute on function public.study_session_save(uuid, text, text, date, integer, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 7) Legacy RPC compatibility wrappers
-- ---------------------------------------------------------------------------

-- Old Free Study callers use the zero-argument signature. Delegate explicitly
-- with NULL::uuid so the new plan-aware implementation remains authoritative.
create function public.study_session_start()
returns public.study_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return public.study_session_start(NULL::uuid);
end;
$$;

-- Old save callers provide no duration or completion decision. Use the stored
-- server-measured duration and an explicit false so a legacy client can never
-- implicitly complete a planned session.
create function public.study_session_save(
  p_session_id uuid,
  p_title text,
  p_skill text,
  p_activity_date date
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_duration_minutes integer;
  v_ended_at timestamptz;
begin
  select s.duration_minutes, s.ended_at
    into v_duration_minutes, v_ended_at
    from public.study_sessions s
   where s.id = p_session_id
     and s.user_id = auth.uid()
   for update;

  if not found then
    raise exception 'Study session not found.';
  end if;

  if v_ended_at is null then
    raise exception 'Finish the session before saving it.';
  end if;

  if v_duration_minutes is null or v_duration_minutes <= 0 then
    raise exception 'This session has no final duration.';
  end if;

  return public.study_session_save(
    p_session_id,
    p_title,
    p_skill,
    p_activity_date,
    v_duration_minutes,
    false
  );
end;
$$;

-- CREATE FUNCTION grants EXECUTE to PUBLIC by default; remove it.
revoke all on function public.study_session_start() from public;
revoke all on function public.study_session_save(uuid, text, text, date) from public;

revoke all on function public.study_session_start() from anon;
revoke all on function public.study_session_save(uuid, text, text, date) from anon;

grant execute on function public.study_session_start() to authenticated;
grant execute on function public.study_session_save(uuid, text, text, date) to authenticated;

notify pgrst, 'reload schema';
