-- SyncHub: one-time setup.
-- Run this once in Supabase → SQL Editor, then reload the dashboard's SyncHub page.

create table if not exists public.synchub_sources (
  id uuid primary key default gen_random_uuid(),
  kind text not null unique,
  name text not null,
  url text,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.synchub_sources enable row level security;

-- Signed-in dashboard users can read and manage sources.
drop policy if exists "synchub read" on public.synchub_sources;
create policy "synchub read"
  on public.synchub_sources for select
  to authenticated using (true);

drop policy if exists "synchub write" on public.synchub_sources;
create policy "synchub write"
  on public.synchub_sources for all
  to authenticated using (true) with check (true);

-- Seed the three sources we support today.
insert into public.synchub_sources (kind, name, url, enabled) values
  ('tijori', 'Tijori', 'https://tijori.cerqa.cloud/projects', true),
  ('navvis', 'NavVis / IVION', '', true),
  ('teams',  'Microsoft Teams', 'https://teams.microsoft.com', true)
on conflict (kind) do nothing;
