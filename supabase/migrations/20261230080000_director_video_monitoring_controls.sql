create table if not exists public.mc_video_monitoring_settings (
  monitoring_key text primary key check (monitoring_key in ('uploaded','live','streams')),
  enabled boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.mc_video_monitoring_settings enable row level security;
revoke all on public.mc_video_monitoring_settings from anon, authenticated;
insert into public.mc_video_monitoring_settings(monitoring_key,enabled)
values ('uploaded',true),('live',true),('streams',true)
on conflict (monitoring_key) do nothing;
