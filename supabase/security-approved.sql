-- BIMstream Data Console: only accounts an admin made (or switched on) get in.
--
-- Run ONCE in Supabase -> SQL Editor, BEFORE pushing the code that checks it
-- (otherwise the new code would lock everyone out, you included).
-- Needs security-rls.sql to have been run already (it has).
--
-- 1. Marks every account that is active today as approved by an admin.
-- 2. The database rules then also require that mark, read from the account
--    itself (auth.users), which a user can't change on their own account.
-- Safe to run again.

begin;

-- 1. Today's active accounts: approved.
update auth.users u
set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || '{"approved": true}'::jsonb
where exists (select 1 from public.profiles p where p.id = u.id and p.is_active = true)
  and coalesce(u.raw_app_meta_data ->> 'approved', '') <> 'true';

-- 2. The rules' checks now also need the mark.
create or replace function public.bs_is_active()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = auth.uid()
      and p.is_active = true
      and coalesce(u.raw_app_meta_data ->> 'approved', '') = 'true'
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
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = auth.uid()
      and p.is_active = true
      and p.role = 'admin'
      and coalesce(u.raw_app_meta_data ->> 'approved', '') = 'true'
  );
$$;

commit;

-- 3. Check: every account and whether it may get in (approved and active).
select u.email,
       coalesce(u.raw_app_meta_data ->> 'approved', 'false') as approved,
       p.is_active,
       p.role
from auth.users u
left join public.profiles p on p.id = u.id
order by u.email;
