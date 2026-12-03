-- English Together MVP — Study Room Cancel & Discard, plus history consistency.
-- Apply AFTER 0004_study_room.sql. Additive and safe to re-run: it creates one
-- function, one trigger, one RPC and one replica-identity change. No existing
-- row is read, rewritten or deleted by this migration itself.
--
-- Apply this migration BEFORE deploying the frontend that calls
-- public.study_session_cancel(uuid).
--
-- Design: an unresolved Study Room session (active or completed-but-unsaved)
-- is discarded by deleting the row. There is no cancellation status column:
-- deletion removes it from history, releases the one-unresolved-per-user index
-- and guarantees no Activity can exist for it. Saved sessions are protected.

-- ---------------------------------------------------------------------------
-- 1) Cancel / discard an unresolved session
-- ---------------------------------------------------------------------------

create or replace function public.study_session_cancel(p_session_id uuid)
returns void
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

  -- Serialises against study_session_stop(), study_session_save() and another
  -- concurrent cancel. All three lock the same row before deciding.
  select * into v_row
    from public.study_sessions s
   where s.id = p_session_id
     and s.user_id = auth.uid()
   for update;

  if not found then
    raise exception 'Study session not found.';
  end if;

  if v_row.workspace_id is null
     or v_row.workspace_id <> public.current_workspace_id()
     or not public.is_workspace_member(v_row.workspace_id) then
    raise exception 'Not a member of this workspace.';
  end if;

  if v_row.saved_at is not null
     or exists (
       select 1 from public.activities a
        where a.study_session_id = p_session_id
     ) then
    raise exception 'This study session has already been saved and cannot be discarded.';
  end if;

  delete from public.study_sessions s where s.id = p_session_id;
end;
$$;

revoke all on function public.study_session_cancel(uuid) from public;
grant execute on function public.study_session_cancel(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Deleting a linked Activity removes its Study Room history entry
-- ---------------------------------------------------------------------------

-- activities.study_session_id has ON DELETE SET NULL for the *session* delete
-- direction. Deleting the Activity itself used to leave a saved session row
-- that still looked like valid history. This trigger closes that gap in the
-- same transaction as the user's Activity Log delete. Ordinary activities and
-- planned-session activities have a NULL link and are completely unaffected.
create or replace function public.cleanup_study_session_on_activity_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.study_session_id is null then
    return null; -- manual activity or planned-session activity
  end if;

  -- No auth.uid() check here. A successful Activity DELETE has already been
  -- authorised by activities_delete_own RLS (or is a legitimate server-side
  -- cascade). Skipping this would leave an orphaned Study Room history row.
  -- The function is trigger-only and scopes the delete by both ids, so its
  -- elevated write can only remove the session belonging to the row just
  -- deleted. Ordinary and planned-session activities have a NULL link and
  -- return above, untouched.
  delete from public.study_sessions s
   where s.id = old.study_session_id
     and s.user_id = old.user_id;

  return null;
end;
$$;

drop trigger if exists activities_cleanup_study_session on public.activities;
create trigger activities_cleanup_study_session
  after delete on public.activities
  for each row execute function public.cleanup_study_session_on_activity_delete();

revoke all on function public.cleanup_study_session_on_activity_delete() from public;

-- ---------------------------------------------------------------------------
-- 3) Realtime DELETE events
-- ---------------------------------------------------------------------------

-- The client filters study_sessions changes by workspace_id. With the default
-- replica identity a DELETE payload contains only the primary key, so the
-- partner could miss a cancellation. FULL includes workspace_id in old.
alter table public.study_sessions replica identity full;

notify pgrst, 'reload schema';
