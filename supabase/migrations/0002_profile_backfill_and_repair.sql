-- English Together MVP — profile backfill and idempotent repair.
-- Apply AFTER 0001_initial_schema.sql. Safe to run on a live database:
-- it never overwrites an existing profile and never deletes users.

-- 1) Backfill accounts that were created before the profiles trigger existed.
-- Existing display names and weekly targets are left untouched.
insert into public.profiles (id, display_name)
select
  u.id,
  coalesce(
    nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(u.email, '@', 1), ''),
    'Learner'
  )
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

-- 2) Secure, idempotent runtime repair for a single authenticated user.
-- The user id always comes from auth.uid(); callers cannot supply another id.
create or replace function public.ensure_profile()
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user auth.users%rowtype;
  v_profile public.profiles%rowtype;
  v_display_name text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;

  select * into v_user from auth.users where id = auth.uid();
  if not found then
    raise exception 'Account not found.';
  end if;

  v_display_name := coalesce(
    nullif(trim(v_user.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(v_user.email, '@', 1), ''),
    'Learner'
  );

  -- ON CONFLICT DO NOTHING makes repeated/concurrent initialization safe and
  -- guarantees an existing display name or weekly target is never overwritten.
  insert into public.profiles (id, display_name)
  values (auth.uid(), v_display_name)
  on conflict (id) do nothing;

  select * into v_profile from public.profiles where id = auth.uid();
  return v_profile;
end;
$$;

revoke all on function public.ensure_profile() from public;
grant execute on function public.ensure_profile() to authenticated;
