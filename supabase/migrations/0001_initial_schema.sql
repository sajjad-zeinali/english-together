-- English Together MVP — initial schema, functions and RLS.
-- Apply once to a fresh Supabase project (SQL Editor or `supabase db push`).
-- gen_random_uuid() is built in on PostgreSQL 13+ (Supabase uses a newer version).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) > 0),
  weekly_target_minutes integer not null default 270
    check (weekly_target_minutes between 1 and 10080),
  created_at timestamptz not null default now()
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'English Together' check (char_length(trim(name)) > 0),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

-- A user may belong to at most one workspace. This is an intentional MVP rule.
create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index workspace_members_workspace_idx on public.workspace_members (workspace_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code text not null unique check (code ~ '^[0-9A-F]{12}$'),
  created_by uuid not null references public.profiles(id),
  expires_at timestamptz not null default (now() + interval '7 days'),
  used_at timestamptz,
  used_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create index invitations_workspace_idx on public.invitations (workspace_id);

create table public.planned_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  skill text not null check (skill in ('reading', 'listening', 'speaking', 'writing')),
  title text not null check (char_length(trim(title)) > 0),
  duration_minutes integer not null check (duration_minutes > 0),
  planned_date date,
  completed boolean not null default false,
  created_at timestamptz not null default now()
);

create index planned_sessions_user_date_idx
  on public.planned_sessions (user_id, planned_date);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  skill text not null check (skill in ('reading', 'listening', 'speaking', 'writing')),
  title text not null check (char_length(trim(title)) > 0),
  duration_minutes integer not null check (duration_minutes > 0),
  activity_date date not null default current_date,
  notes text,
  source_url text,
  created_at timestamptz not null default now()
);

create index activities_user_date_idx on public.activities (user_id, activity_date);

-- ---------------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER with a controlled search_path)
-- ---------------------------------------------------------------------------

create or replace function public.is_workspace_member(p_workspace_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = p_workspace_id and m.user_id = auth.uid()
  );
$$;

create or replace function public.current_workspace_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.workspace_id
  from public.workspace_members m
  where m.user_id = auth.uid()
  limit 1;
$$;

-- True when both users share a workspace. Includes the caller itself, which is
-- harmless: callers always have direct access to their own rows anyway.
create or replace function public.shares_workspace_with(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workspace_members a
    join public.workspace_members b on b.workspace_id = a.workspace_id
    where a.user_id = auth.uid() and b.user_id = p_other
  );
$$;

-- ---------------------------------------------------------------------------
-- Triggers: profile creation and the two-member limit
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(split_part(new.email, '@', 1), ''),
      'Learner'
    )
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.enforce_workspace_member_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- BEFORE INSERT: the new row is not counted yet, so two existing rows mean
  -- this insert would create a third member.
  if (select count(*) from public.workspace_members
      where workspace_id = new.workspace_id) >= 2 then
    raise exception 'This workspace already has two members.';
  end if;
  return new;
end;
$$;

create trigger workspace_members_limit
  before insert on public.workspace_members
  for each row execute function public.enforce_workspace_member_limit();

-- ---------------------------------------------------------------------------
-- RPCs: the only allowed way to create memberships or invitations
-- ---------------------------------------------------------------------------

create or replace function public.create_workspace(p_name text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_workspace_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;

  if exists (select 1 from public.workspace_members where user_id = auth.uid()) then
    raise exception 'You already belong to a workspace.';
  end if;

  insert into public.workspaces (name, created_by)
  values (coalesce(nullif(trim(p_name), ''), 'English Together'), auth.uid())
  returning id into v_workspace_id;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (v_workspace_id, auth.uid(), 'owner');

  return v_workspace_id;
end;
$$;

create or replace function public.create_invitation()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_workspace_id uuid;
  v_code text;
begin
  v_workspace_id := public.current_workspace_id();

  if v_workspace_id is null then
    raise exception 'Create or join a workspace first.';
  end if;

  if not public.is_workspace_member(v_workspace_id) then
    raise exception 'Not a member of this workspace.';
  end if;

  if (select count(*) from public.workspace_members
      where workspace_id = v_workspace_id) >= 2 then
    raise exception 'This workspace already has two members.';
  end if;

  -- Only one active (unused) invitation may exist for a workspace.
  delete from public.invitations
  where workspace_id = v_workspace_id and used_at is null;

  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
    exit when not exists (select 1 from public.invitations where code = v_code);
  end loop;

  insert into public.invitations (workspace_id, code, created_by)
  values (v_workspace_id, v_code, auth.uid());

  return v_code;
end;
$$;

create or replace function public.redeem_invitation(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invitation public.invitations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;

  -- Lock the invitation row so two requests cannot consume the same code.
  select * into v_invitation
  from public.invitations
  where code = upper(trim(coalesce(p_code, '')))
  for update;

  if not found then
    raise exception 'Invalid invitation code.';
  end if;

  if v_invitation.used_at is not null then
    raise exception 'This invitation code has already been used.';
  end if;

  if v_invitation.expires_at <= now() then
    raise exception 'This invitation code has expired.';
  end if;

  if exists (select 1 from public.workspace_members where user_id = auth.uid()) then
    raise exception 'You already belong to a workspace.';
  end if;

  if (select count(*) from public.workspace_members
      where workspace_id = v_invitation.workspace_id) >= 2 then
    raise exception 'This workspace already has two members.';
  end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (v_invitation.workspace_id, auth.uid(), 'member');

  update public.invitations
  set used_at = now(), used_by = auth.uid()
  where id = v_invitation.id;

  return v_invitation.workspace_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.invitations enable row level security;
alter table public.planned_sessions enable row level security;
alter table public.activities enable row level security;

create policy "profiles_select_self_or_partner"
  on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_workspace_with(id));

create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy "workspaces_select_member"
  on public.workspaces for select to authenticated
  using (public.is_workspace_member(id));

create policy "workspace_members_select_member"
  on public.workspace_members for select to authenticated
  using (public.is_workspace_member(workspace_id) or user_id = auth.uid());

create policy "invitations_select_creator_or_member"
  on public.invitations for select to authenticated
  using (created_by = auth.uid() or public.is_workspace_member(workspace_id));

create policy "planned_sessions_select_self_or_partner"
  on public.planned_sessions for select to authenticated
  using (user_id = auth.uid() or public.shares_workspace_with(user_id));

create policy "planned_sessions_insert_own"
  on public.planned_sessions for insert to authenticated
  with check (user_id = auth.uid());

create policy "planned_sessions_update_own"
  on public.planned_sessions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "planned_sessions_delete_own"
  on public.planned_sessions for delete to authenticated
  using (user_id = auth.uid());

create policy "activities_select_self_or_partner"
  on public.activities for select to authenticated
  using (user_id = auth.uid() or public.shares_workspace_with(user_id));

create policy "activities_insert_own"
  on public.activities for insert to authenticated
  with check (user_id = auth.uid());

create policy "activities_update_own"
  on public.activities for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "activities_delete_own"
  on public.activities for delete to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Privileges: deny by default, grant only what the app needs.
-- ---------------------------------------------------------------------------

grant usage on schema public to authenticated;

grant select, insert, update, delete on
  public.profiles, public.planned_sessions, public.activities
to authenticated;

grant select on
  public.workspaces, public.workspace_members, public.invitations
to authenticated;

revoke all on function public.is_workspace_member(uuid) from public;
revoke all on function public.current_workspace_id() from public;
revoke all on function public.shares_workspace_with(uuid) from public;
revoke all on function public.create_workspace(text) from public;
revoke all on function public.create_invitation() from public;
revoke all on function public.redeem_invitation(text) from public;
revoke all on function public.handle_new_user() from public;
revoke all on function public.enforce_workspace_member_limit() from public;

grant execute on function public.is_workspace_member(uuid) to authenticated;
grant execute on function public.current_workspace_id() to authenticated;
grant execute on function public.shares_workspace_with(uuid) to authenticated;
grant execute on function public.create_workspace(text) to authenticated;
grant execute on function public.create_invitation() to authenticated;
grant execute on function public.redeem_invitation(text) to authenticated;
