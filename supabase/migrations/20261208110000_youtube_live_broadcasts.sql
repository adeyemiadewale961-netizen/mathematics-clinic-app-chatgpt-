create table if not exists public.mc_youtube_live_broadcasts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 3 and 120),
  description text not null default '' check (length(description) <= 5000),
  youtube_broadcast_id text not null unique,
  youtube_stream_id text not null,
  video_id text not null,
  live_chat_id text,
  watch_url text not null,
  scheduled_start timestamptz not null,
  privacy_status text not null default 'public' check (privacy_status in ('public','unlisted')),
  audience text not null default 'all' check (audience = 'all'),
  status text not null default 'created' check (status in ('created','live','complete','cancelled')),
  created_by uuid not null references auth.users(id),
  went_live_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists mc_youtube_live_one_active_broadcast
  on public.mc_youtube_live_broadcasts ((status))
  where status = 'live';

create index if not exists mc_youtube_live_schedule_idx
  on public.mc_youtube_live_broadcasts (scheduled_start desc);

alter table public.mc_youtube_live_broadcasts enable row level security;
revoke all on public.mc_youtube_live_broadcasts from public, anon, authenticated;
grant all on public.mc_youtube_live_broadcasts to service_role;

alter table public.mc_director_audit_log
  drop constraint if exists mc_director_audit_log_target_type_check;

alter table public.mc_director_audit_log
  add constraint mc_director_audit_log_target_type_check
  check (target_type = any (array[
    'branch'::text,
    'role'::text,
    'app_setting'::text,
    'staff'::text,
    'competition'::text,
    'youtube_live'::text
  ]));
