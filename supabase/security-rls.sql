-- BIMstream Data Console: database security rules (Row Level Security)
--
-- Run ONCE in Supabase -> SQL Editor, AFTER the new dashboard code is live and you
-- have set up your own two-factor sign-in.
--
-- What it does
--  * Nobody who isn't signed in can read or change anything through the public key.
--  * projects, data_entries: only signed-in, ACTIVE users whose session passed the
--    two-factor code (aal2) can read and edit, as they do today.
--  * profiles: everyone can read their OWN profile (needed at sign-in); admins
--    (with two-factor) can read all profiles. Nobody can change a profile from the
--    browser: role / active / two-factor changes go through the dashboard's server,
--    which checks for an admin. So no one can make themselves admin.
--  * The old update_user_role database function can no longer be called from the browser.
--  * Storage ("synchub" bucket) is untouched: it has no policies, so only the server reads it.
--
-- Safe to run again: it replaces its own rules each time.
-- To undo in an emergency: supabase/security-rls-undo.sql

begin;

-- 1. Helper checks (security definer: they read profiles without tripping the rules below)
create or replace function public.bs_is_active()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active = true
  );
$$;

create or replace function public.bs_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active = true and role = 'admin'
  );
$$;

-- True when this session passed the two-factor code.
create or replace function public.bs_passed_2fa()
returns boolean
language sql
stable
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

revoke all on function public.bs_is_active() from public, anon;
revoke all on function public.bs_is_admin() from public, anon;
revoke all on function public.bs_passed_2fa() from public, anon;
grant execute on function public.bs_is_active() to authenticated;
grant execute on function public.bs_is_admin() to authenticated;
grant execute on function public.bs_passed_2fa() to authenticated;

-- 2. Turn the rules on
alter table public.projects enable row level security;
alter table public.data_entries enable row level security;
alter table public.profiles enable row level security;

-- 3. projects and data_entries: active team members with two-factor
drop policy if exists "bs team access" on public.projects;
create policy "bs team access" on public.projects
  for all to authenticated
  using (public.bs_is_active() and public.bs_passed_2fa())
  with check (public.bs_is_active() and public.bs_passed_2fa());

drop policy if exists "bs team access" on public.data_entries;
create policy "bs team access" on public.data_entries
  for all to authenticated
  using (public.bs_is_active() and public.bs_passed_2fa())
  with check (public.bs_is_active() and public.bs_passed_2fa());

-- 4. profiles: read own; admins read all; no browser writes
drop policy if exists "bs read own profile" on public.profiles;
create policy "bs read own profile" on public.profiles
  for select to authenticated
  using (id = auth.uid());

drop policy if exists "bs admins read all profiles" on public.profiles;
create policy "bs admins read all profiles" on public.profiles
  for select to authenticated
  using (public.bs_is_admin() and public.bs_passed_2fa());

-- Supabase's own sign-up process may create the profile row for a new user.
drop policy if exists "bs auth service creates profiles" on public.profiles;
create policy "bs auth service creates profiles" on public.profiles
  for insert to supabase_auth_admin
  with check (true);

-- 5. Not signed in = no table access at all
revoke all on public.projects, public.data_entries, public.profiles from anon;

-- 6. The old role-change function: server only from now on
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'update_user_role'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;

commit;

-- 7. Check (read-only): every row should say rls_on = true
select c.relname as table_name, c.relrowsecurity as rls_on
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname in ('projects', 'data_entries', 'profiles')
order by 1;
