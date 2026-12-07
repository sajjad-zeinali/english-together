-- English Together MVP — persistent, server-authoritative pause for Study Room.
-- Apply AFTER 0004_study_room.sql, 0005_study_session_cancel.sql and
-- 0006_protect_plan_logged_at_insert.sql. Additive and safe to re-run: no
-- existing row is read, rewritten or deleted except backfilling the NEW
-- running_since column on currently active sessions.
--
-- Apply this migration BEFORE deploying the frontend that calls
-- public.study_session_pause(uuid) / public.study_session_resume(uuid).
--
-- Design: accumulated_ms banks completed running segments; running_since marks
-- the current running segment and is NULL while paused. Stop excludes every
-- paused interval because it only adds the open segment when running_since is
-- non-NULL. Timestamps and durations remain database-owned; Presence is not
-- involved in any calculation.

-- ---------------------------------------------------------------------------
-- 1) Columns
-- ---------------------------------------------------------------------------

alter table public.study_sessions
  add column if not exists paused_at timestamptz,
  add column if not exists running_since timestamptz,
  add column if not exists accumulated_ms bigint not null default 0;

-- Existing active sessions keep exactly their previous elapsed time: the new
-- running segment starts at the original server start timestamp. Completed
-- rows already have authoritative duration columns and are left untouched.
update public.study_sessions s
   set running_since = s.started_at
 where s.ended_at is null
   and s.running_since is null
   -- A re-run must not convert an explicitly paused session into a running one:
   -- that would give it both timestamps and violate study_sessions_pause_check.
   and s.paused_at is null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'study_sessions_accumulated_ms_check'
       and conrelid = 'public.study_sessions'::regclass
  ) then
    alter table public.study_sessions
      add constraint study_sessions_accumulated_ms_check check (accumulated_ms >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'study_sessions_pause_check'
       and conrelid = 'public.study_sessions'::regclass
  ) then
    -- An active session has exactly one of running_since / paused_at.
    -- A finished session has neither: both are cleared atomically by Stop.
    alter table public.study_sessions
      add constraint study_sessions_pause_check check (
        (ended_at is null and (paused_at is null) <> (running_since is null))
        or (ended_at is not null and paused_at is null and running_since is null)
      );
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2) Pause / Resume
-- ---------------------------------------------------------------------------

-- Idempotent: an already-paused or already-ended session is returned unchanged
-- so a retry or a second device never banks the same interval twice.
create or replace function public.study_session_pause(p_session_id uuid)
returns public.study_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.study_sessions%rowtype;
  v_now timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;

  v_now := now();

  update public.study_sessions s
     set accumulated_ms = s.accumulated_ms + case
           when s.running_since is null then 0
           else greatest(0, (extract(epoch from (v_now - s.running_since)) * 1000)::bigint)
         end,
         paused_at     = v_now,
         running_since = null
   where s.id = p_session_id
     and s.user_id = auth.uid()
     and s.ended_at is null
     and s.paused_at is null
  returning * into v_row;

  if found then
    return v_row;
  end if;

  select * into v_row
    from public.study_sessions s
   where s.id = p_session_id
     and s.user_id = auth.uid();
  if not found then
    raise exception 'Study session not found.';
  end if;
  if v_row.workspace_id is null
     or v_row.workspace_id <> public.current_workspace_id()
     or not public.is_workspace_member(v_row.workspace_id) then
    raise exception 'Not a member of this workspace.';
  end if;
  return v_row; -- Already paused (or stopped): no-op.
end $$;

-- Idempotent: an already-running session is returned unchanged. Resetting
-- running_since on a running session would silently erase focused time.
create or replace function public.study_session_resume(p_session_id uuid)
returns public.study_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.study_sessions%rowtype;
  v_now timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;

  v_now := now();

  update public.study_sessions s
     set paused_at     = null,
         running_since = v_now
   where s.id = p_session_id
     and s.user_id = auth.uid()
     and s.ended_at is null
     and s.paused_at is not null
  returning * into v_row;

  if found then
    return v_row;
  end if;

  select * into v_row
    from public.study_sessions s
   where s.id = p_session_id
     and s.user_id = auth.uid();
  if not found then
    raise exception 'Study session not found.';
  end if;
  if v_row.workspace_id is null
     or v_row.workspace_id <> public.current_workspace_id()
     or not public.is_workspace_member(v_row.workspace_id) then
    raise exception 'Not a member of this workspace.';
  end if;
  return v_row; -- Already running (or stopped): no-op.
end $$;

-- ---------------------------------------------------------------------------
-- 3) Stop — server-authoritative focused duration
-- ---------------------------------------------------------------------------

create or replace function public.study_session_stop(p_session_id uuid)
returns public.study_sessions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row         public.study_sessions%rowtype;
  v_workspace   uuid;
  v_now         timestamptz;
  v_focused_ms  bigint;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;

  v_now := now();

  -- Lock the row so a concurrent Pause/Resume/Cancel/Save cannot change the
  -- segment boundary while the final duration is being computed.
  select coalesce(s.accumulated_ms, 0)
         + case
             when s.running_since is null then 0
             else greatest(0, (extract(epoch from (v_now - s.running_since)) * 1000)::bigint)
           end
    into v_focused_ms
    from public.study_sessions s
   where s.id = p_session_id
     and s.user_id = auth.uid()
     and s.ended_at is null
   for update;

  if found then
    update public.study_sessions s
       set ended_at         = v_now,
           -- A sub-second session legitimately stores 0 seconds and 1 minute;
           -- the CHECK requires duration_seconds to be non-NULL, not positive.
           duration_seconds = greatest(0, floor(v_focused_ms / 1000.0))::bigint,
           duration_minutes = greatest(1, ceil(v_focused_ms / 60000.0))::integer,
           paused_at        = null,
           running_since    = null
     where s.id = p_session_id
       and s.user_id = auth.uid()
       and s.ended_at is null
    returning * into v_row;
    return v_row;
  end if;

  -- Another tab/device may have stopped it first: return the same stopped row.
  select * into v_row
    from public.study_sessions s
   where s.id = p_session_id
     and s.user_id = auth.uid();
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
end $$;

-- ---------------------------------------------------------------------------
-- 4) Privileges
-- ---------------------------------------------------------------------------

revoke all on function public.study_session_pause(uuid) from public;
revoke all on function public.study_session_resume(uuid) from public;
revoke all on function public.study_session_stop(uuid) from public;

grant execute on function public.study_session_pause(uuid) to authenticated;
grant execute on function public.study_session_resume(uuid) to authenticated;
grant execute on function public.study_session_stop(uuid) to authenticated;

notify pgrst, 'reload schema';
