create table if not exists public.mc_chat_live_broadcast (
  singleton boolean primary key default true check (singleton),
  youtube_video_id text,
  title text not null default 'Mathematics Clinic Live Meeting',
  scheduled_at timestamptz,
  is_live boolean not null default false,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint mc_chat_live_broadcast_video_id_check
    check (youtube_video_id is null or youtube_video_id ~ '^[A-Za-z0-9_-]{11}$')
);

insert into public.mc_chat_live_broadcast (singleton)
values (true)
on conflict (singleton) do nothing;

alter table public.mc_chat_live_broadcast enable row level security;

drop policy if exists "Signed-in users can view clinic live broadcast" on public.mc_chat_live_broadcast;
create policy "Signed-in users can view clinic live broadcast"
on public.mc_chat_live_broadcast for select to authenticated using (true);

drop policy if exists "Clinic directors can create live broadcast" on public.mc_chat_live_broadcast;
create policy "Clinic directors can create live broadcast"
on public.mc_chat_live_broadcast for insert to authenticated
with check (public.mc_current_user_has_role(array['director','lead','admin']));

drop policy if exists "Clinic directors can update live broadcast" on public.mc_chat_live_broadcast;
create policy "Clinic directors can update live broadcast"
on public.mc_chat_live_broadcast for update to authenticated
using (public.mc_current_user_has_role(array['director','lead','admin']))
with check (public.mc_current_user_has_role(array['director','lead','admin']));

grant select, insert, update on public.mc_chat_live_broadcast to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.mc_chat_live_broadcast;
exception when duplicate_object then null;
when undefined_object then null;
end $$;
