-- Prayer Time: public authenticated read, Global Director-only category management.
create table if not exists public.mc_prayer_videos (
  video_id text primary key check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  category text not null default 'General' check (char_length(category) between 1 and 60),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
alter table public.mc_prayer_videos enable row level security;
revoke all on public.mc_prayer_videos from anon;
grant select on public.mc_prayer_videos to authenticated;
grant insert, update, delete on public.mc_prayer_videos to authenticated;
drop policy if exists "Signed-in members can read prayer video categories" on public.mc_prayer_videos;
create policy "Signed-in members can read prayer video categories" on public.mc_prayer_videos for select to authenticated using (true);
drop policy if exists "Global Director manages prayer video categories" on public.mc_prayer_videos;
create policy "Global Director manages prayer video categories" on public.mc_prayer_videos for all to authenticated
using (exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and lower(ur.role::text) = 'director' and ur.branch_id is null))
with check (exists (select 1 from public.user_roles ur where ur.user_id = (select auth.uid()) and lower(ur.role::text) = 'director' and ur.branch_id is null));
