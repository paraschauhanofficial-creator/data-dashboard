-- EMERGENCY UNDO for supabase/security-rls.sql
--
-- Use only if the dashboard stops working after the security rules and you need it
-- back at once. This REOPENS the data to anyone holding the public key, exactly as
-- before. Tell Claude what broke, fix it, then run security-rls.sql again.

begin;

drop policy if exists "bs team access" on public.projects;
drop policy if exists "bs team access" on public.data_entries;
drop policy if exists "bs read own profile" on public.profiles;
drop policy if exists "bs admins read all profiles" on public.profiles;
drop policy if exists "bs auth service creates profiles" on public.profiles;

alter table public.projects disable row level security;
alter table public.data_entries disable row level security;
alter table public.profiles disable row level security;

grant all on public.projects, public.data_entries, public.profiles to anon;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'update_user_role'
  loop
    execute format('grant execute on function %s to anon, authenticated', f.sig);
  end loop;
end $$;

commit;
