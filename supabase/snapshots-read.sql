-- BIMstream Data Console: let pages read their saved results directly
--
-- Run ONCE in Supabase -> SQL Editor (safe to run again).
--
-- What it does
--  * Signed-in users who are ACTIVE, were made by an admin, and passed the
--    two-factor code can READ files under "snap/" in the private "synchub"
--    bucket. Those are the pages' saved results (no secrets, no settings).
--  * Nobody can write, change or delete anything there from the browser;
--    only the dashboard's server writes.
--  * Everything else in the bucket (settings, raw stores) stays server-only.
--
-- To undo:  drop policy if exists "bs read saved results" on storage.objects;

-- Helper checks (the same as in security-rls.sql; created here too in case
-- that file was not run).
create or replace function public.bs_is_active()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_active = true);
$$;

create or replace function public.bs_passed_2fa()
returns boolean
language sql
stable
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;

revoke all on function public.bs_is_active() from public, anon;
revoke all on function public.bs_passed_2fa() from public, anon;
grant execute on function public.bs_is_active() to authenticated;
grant execute on function public.bs_passed_2fa() to authenticated;

drop policy if exists "bs read saved results" on storage.objects;
create policy "bs read saved results"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'synchub'
    and name like 'snap/%'
    and public.bs_is_active()
    and public.bs_passed_2fa()
    and coalesce((auth.jwt() -> 'app_metadata' ->> 'approved')::boolean, false)
  );
