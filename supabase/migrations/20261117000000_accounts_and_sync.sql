-- loosedraw: accounts and cloud sync.
--
-- The app is local-first: every scene lives in the browser and works
-- without an account. Signing in copies scenes here so they follow the
-- user to other devices. Each row belongs to one user, and row level
-- security lets a user see and change only their own rows.
--
-- Times are milliseconds since 1970, as the app keeps them, so a value
-- read back compares exactly with the one the device wrote.

create table public.scenes (
  id          text primary key,
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null default 'Untitled',
  folder_id   text,
  background  text,
  shapes      jsonb not null default '[]'::jsonb,
  created_at  bigint not null,
  updated_at  bigint not null,
  -- In the trash since this time; null when not in the trash.
  deleted_at  bigint,
  -- Deleted for good. The row stays, emptied, so other devices learn of the
  -- deletion instead of uploading their copy again.
  purged      boolean not null default false,
  -- When the server last received a change, for support and debugging.
  synced_at   timestamptz not null default now(),
  -- One scene may hold at most 5 MB. Pasted images are the usual way to
  -- reach it; they will move to file storage later.
  constraint scenes_size check (pg_column_size(shapes) <= 5 * 1024 * 1024),
  constraint scenes_name_length check (char_length(name) <= 200)
);

create index scenes_owner_updated on public.scenes (owner, updated_at);

-- Folders are one small list per user, replaced as a whole.
create table public.workspaces (
  owner       uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  folders     jsonb not null default '[]'::jsonb,
  updated_at  bigint not null,
  synced_at   timestamptz not null default now(),
  constraint workspaces_size check (pg_column_size(folders) <= 256 * 1024)
);

create or replace function public.touch_synced_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.synced_at := now();
  return new;
end;
$$;

create trigger scenes_touch before update on public.scenes
  for each row execute function public.touch_synced_at();
create trigger workspaces_touch before update on public.workspaces
  for each row execute function public.touch_synced_at();

alter table public.scenes enable row level security;
alter table public.workspaces enable row level security;

-- "(select auth.uid())" is evaluated once per query, not once per row.
create policy "Own scenes" on public.scenes
  for all to authenticated
  using ((select auth.uid()) = owner)
  with check ((select auth.uid()) = owner);

create policy "Own workspace" on public.workspaces
  for all to authenticated
  using ((select auth.uid()) = owner)
  with check ((select auth.uid()) = owner);

-- Visitors who are not signed in get nothing.
revoke all on public.scenes, public.workspaces from anon;
