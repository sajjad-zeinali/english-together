-- English Together MVP — Study Room.
-- Apply AFTER 0001_initial_schema.sql, 0002_profile_backfill_and_repair.sql and
-- 0003_planned_session_logging.sql. Additive and safe to re-run: it never reads,
-- rewrites or deletes existing rows.
--
-- Apply this migration BEFORE deploying the frontend that calls the new RPCs.
--
-- Design: the study_sessions row is the single source of truth for study state.
-- Timestamps and durations are produced here, never by a browser. Presence is
-- a separate, best-effort connection signal and is never used to stop a session.
-- `saved_at` is a durable exactly-once flag, mirroring 0003's `logged_at`.

-- ---------------------------------------------------------------------------
-- 1) Study sessions
-- ---------------------------------------------------------------------------

create table if not exists public.study_sessions (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspaces(id) on delete cascade,
  user_id           uuid not null references public.profiles(id) on delete cascade,
  started_at        timestamptz not null,          -- set by study_session_start()
  ended_at          timestamptz,                   -- NULL means the session is active
  duration_seconds  bigint,                        -- computed by study_session_stop()
  duration_minutes  integer,                       -- derived; used by activities
  saved_at          timestamptz,                   -- durable exactly-once flag
  title             text,                          -- captured at save time
  skill             text,                          -- captured at save time
  activity_date     date,                          -- Gregorian ISO, chosen in the form
  created_at        timestamptz not null default now(),

  constraint study_sessions_skill_check
    check (skill is null or skill in ('reading', 'listening', 'speaking', 'writing')),
  constraint study_sessions_title_check
    check (title is null or char_length(trim(title)) > 0),
  constraint study_sessions_times_check
    check (ended_at is null or ended_at >= started_at),
  constraint study_sessions_duration_check check (
    (ended_at is null and duration_seconds is null and duration_minutes is null)
    or
    -- A CHECK with a NULL expression passes in PostgreSQL, so require the
    -- minutes column explicitly rather than relying on `> 0` alone.
    (ended_at is not null
     and duration_seconds is not null
     and duration_minutes is not null
     and duration_minutes > 0)
  ),
  constraint study_sessions_saved_check
    check (saved_at is null or ended_at is not null)
);

-- Enforced by PostgreSQL, so two simultaneous Start requests cannot produce
-- two active sessions for the same user.
create unique index if not exists study_sessions_one_active_per_user
  on public.study_sessions (user_id) where ended_at is null;

-- Stronger invariant: at most one UNRESOLVED session per user — active OR
-- completed but not yet saved. This stops another device (or a concurrent
-- request) from starting a new session while the previous one is still waiting
-- to be saved, which would otherwise hide it from recovery.
create unique index if not exists study_sessions_one_unresolved_per_user
  on public.study_sessions (user_id) where saved_at is null;

create index if not exists study_sessions_workspace_recent_idx
  on public.study_sessions (workspace_id, started_at desc);
create index if not exists study_sessions_user_recent_idx
  on public.study_sessions (user_id, started_at desc);

-- ---------------------------------------------------------------------------
-- 2) Durable link from an activity to its Study Room session
-- ---------------------------------------------------------------------------

alter table public.activities add column if not exists study_session_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'activities_study_session_fkey'
  ) then
    alter table public.activities
      add constraint activities_study_session_fkey
      foreign key (study_session_id) references public.study_sessions(id)
      on delete set null; -- deleting a session never deletes its activity
  end if;
end $$;

-- PostgreSQL permits many NULLs in a unique index, so manual activities and
-- planned-session logging are completely unaffected.
create unique index if not exists activities_one_per_study_session
  on public.activities (study_session_id) where study_session_id is not null;

-- ---------------------------------------------------------------------------
-- 3) Protect the link and tighten activity column privileges
-- ---------------------------------------------------------------------------

create or replace function public.validate_activity_study_link()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner   uuid;
  v_ended   timestamptz;
  v_saved   timestamptz;
begin
  if tg_op = 'INSERT' then
    if new.study_session_id is null then
      return new; -- ordinary/manual activity: no Study Room link to claim
    end if;

    -- The only legitimate writer is the SECURITY DEFINER save RPC, which sets
    -- this transaction-local flag. PostgREST cannot call set_config.
    if coalesce(current_setting('et.internal_study_save', true), '') <> 'on' then
      raise exception 'Study Room activities can only be created by saving a study session.';
    end if;

    select s.user_id, s.ended_at, s.saved_at
      into v_owner, v_ended, v_saved
      from public.study_sessions s
      where s.id = new.study_session_id
      for update;

    if not found or v_owner is null or v_owner <> auth.uid() then
      raise exception 'Study Room session not found or not owned by you.';
    end if;
    if v_ended is null then
      raise exception 'Finish the study session before saving it.';
    end if;
    if v_saved is not null then
      raise exception 'This study session has already been saved.';
    end if;

    return new;
  end if;

  -- UPDATE: ownership and the link are immutable. The one permitted change is
  -- the ON DELETE SET NULL referential action, which fires only when the
  -- referenced session no longer exists.
  if new.user_id is distinct from old.user_id then
    raise exception 'Activity ownership cannot be changed.';
  end if;

  if new.study_session_id is distinct from old.study_session_id then
    if new.study_session_id is null
       and old.study_session_id is not null
       and not exists (
         select 1 from public.study_sessions s where s.id = old.study_session_id
       ) then
      return new; -- referential action from deleting the session
    end if;
    raise exception 'The study-session link cannot be changed.';
  end if;

  return new;
end;
$$;

drop trigger if exists activities_validate_study_link on public.activities;
create trigger activities_validate_study_link
  before insert or update of study_session_id, user_id on public.activities
  for each row execute function public.validate_activity_study_link();

-- 0001 granted table-wide INSERT/UPDATE. Replace them with the exact columns
-- the app writes. study_session_id is intentionally excluded, so no ordinary
-- client can forge or duplicate a Study Room activity. SELECT and DELETE stay
-- as they are, so Activity Log editing/deletion keeps working.
revoke insert, update on public.activities from authenticated;
grant insert (user_id, skill, title, duration_minutes, activity_date,
              notes, source_url, planned_session_id) on public.activities to authenticated;
grant update (skill, title, duration_minutes, activity_date,
              notes, source_url, planned_session_id) on public.activities to authenticated;

-- ---------------------------------------------------------------------------
-- 4) RLS — reads only; all writes go through RPCs
-- ---------------------------------------------------------------------------

alter table public.study_sessions enable row level security;

drop policy if exists study_sessions_select_self_or_partner on public.study_sessions;
create policy study_sessions_select_self_or_partner
  on public.study_sessions for select to authenticated
  using (user_id = auth.uid() or public.shares_workspace_with(user_id));

revoke all on public.study_sessions from anon;
revoke all on public.study_sessions from authenticated;
grant select on public.study_sessions to authenticated;

-- ---------------------------------------------------------------------------
-- 5) RPCs — the only way to change study-session state
-- ---------------------------------------------------------------------------

-- Idempotent Start. Returns the existing active row if one already exists.
-- Refuses to create a new session while an earlier one is completed but still
-- unsaved; the database index enforces this even if this check is bypassed.
create or replace function public.study_session_start()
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

  select * into v_row
    from public.study_sessions s
   where s.user_id = auth.uid() and s.ended_at is null;
  if found then
    return v_row; -- duplicate click / refresh / second device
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
    insert into public.study_sessions (workspace_id, user_id, started_at)
    values (v_workspace, auth.uid(), now())
    returning * into v_row;
  exception when unique_violation then
    -- A concurrent Start won the partial-index race: adopt its session.
    select * into v_row
      from public.study_sessions s
     where s.user_id = auth.uid() and s.ended_at is null;
    if found then
      return v_row;
    end if;
    -- The winner may already have been stopped by a concurrent request: there
    -- is still an unresolved session, so never create a second one here.
    raise exception 'Save your previous study session before starting a new one.';
  end;

  return v_row;
end;
$$;

-- Idempotent Stop. ended_at and the final duration come from one server-side
-- now() value; the client supplies no timestamps.
create or replace function public.study_session_stop(p_session_id uuid)
returns public.study_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row       public.study_sessions%rowtype;
  v_workspace uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;

  update public.study_sessions s
     set ended_at         = now(),
         duration_seconds = greatest(0, floor(extract(epoch from (now() - s.started_at)))::bigint),
         duration_minutes = greatest(1, ceil(extract(epoch from (now() - s.started_at)) / 60.0))::integer
   where s.id = p_session_id
     and s.user_id = auth.uid()
     and s.ended_at is null
  returning * into v_row;

  if found then
    return v_row;
  end if;

  -- Another tab/device may have stopped it first: return the same stopped row.
  select * into v_row
    from public.study_sessions s
   where s.id = p_session_id and s.user_id = auth.uid();
  if not found then
    raise exception 'Study session not found.';
  end if;
  select s.workspace_id into v_workspace
    from public.study_sessions s where s.id = p_session_id;
  if v_workspace is null
     or v_workspace <> public.current_workspace_id()
     or not public.is_workspace_member(v_workspace) then
    raise exception 'Not a member of this workspace.';
  end if;
  return v_row;
end;
$$;

-- Recover the current user's authoritative state: an active session first,
-- otherwise the most recent completed-but-unsaved session, otherwise NULL.
create or replace function public.study_session_recover()
returns public.study_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.study_sessions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;

  select * into v_row
    from public.study_sessions s
   where s.user_id = auth.uid() and s.ended_at is null
   order by s.started_at desc
   limit 1;
  if found then
    return v_row;
  end if;

  select * into v_row
    from public.study_sessions s
   where s.user_id = auth.uid() and s.ended_at is not null and s.saved_at is null
   order by s.ended_at desc
   limit 1;
  if not found then
    return null;
  end if;
  return v_row;
end;
$$;

-- Atomic, retry-safe Save. One transaction: lock -> validate -> insert the
-- activity -> set the durable saved_at flag. Repeats return the existing id.
create or replace function public.study_session_save(
  p_session_id    uuid,
  p_title         text,
  p_skill         text,
  p_activity_date date
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session     public.study_sessions%rowtype;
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

  select * into v_session
    from public.study_sessions s
   where s.id = p_session_id and s.user_id = auth.uid()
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
    -- deleted the activity from the Activity Log; no new row is created.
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
  insert into public.activities
    (user_id, skill, title, duration_minutes, activity_date, study_session_id)
  values
    (auth.uid(), p_skill, trim(p_title), v_session.duration_minutes,
     p_activity_date, p_session_id)
  returning id into v_activity_id;
  perform set_config('et.internal_study_save', '', true);

  update public.study_sessions s
     set saved_at      = now(),
         title         = trim(p_title),
         skill         = p_skill,
         activity_date = p_activity_date
   where s.id = p_session_id;

  return v_activity_id;
end;
$$;

-- Lightweight server clock for optional display-timer skew calibration.
-- It never affects stored durations, which are always computed by PostgreSQL.
create or replace function public.study_server_now()
returns timestamptz
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select now();
$$;

revoke all on function public.validate_activity_study_link() from public;
revoke all on function public.study_session_start() from public;
revoke all on function public.study_session_stop(uuid) from public;
revoke all on function public.study_session_recover() from public;
revoke all on function public.study_session_save(uuid, text, text, date) from public;
revoke all on function public.study_server_now() from public;

grant execute on function public.study_session_start() to authenticated;
grant execute on function public.study_session_stop(uuid) to authenticated;
grant execute on function public.study_session_recover() to authenticated;
grant execute on function public.study_session_save(uuid, text, text, date) to authenticated;
grant execute on function public.study_server_now() to authenticated;

-- ---------------------------------------------------------------------------
-- 6) Realtime publication (Presence itself needs no publication)
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'study_sessions'
  ) then
    alter publication supabase_realtime add table public.study_sessions;
  end if;
end $$;

-- Make PostgREST pick up the new column, functions and privileges immediately.
notify pgrst, 'reload schema';
