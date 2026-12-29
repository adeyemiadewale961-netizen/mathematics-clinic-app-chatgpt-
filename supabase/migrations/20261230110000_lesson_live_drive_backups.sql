create table if not exists public.mc_lesson_live_backups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_unit_id uuid not null references public.mc_lesson_units(id) on delete cascade,
  broadcast_id text not null references public.mc_youtube_live_sessions(broadcast_id) on delete cascade,
  drive_file_id text,
  file_name text not null,
  mime_type text not null,
  total_bytes bigint not null check (total_bytes > 0),
  uploaded_bytes bigint not null default 0 check (uploaded_bytes >= 0),
  status text not null default 'staging' check (status in ('staging','stored','deleted','failed')),
  last_error text,
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  deleted_at timestamptz,
  unique (broadcast_id)
);
create table if not exists public.mc_lesson_live_backup_sessions (
  backup_id uuid primary key references public.mc_lesson_live_backups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  upload_url text not null,
  created_at timestamptz not null default now()
);
alter table public.mc_lesson_live_backups enable row level security;
alter table public.mc_lesson_live_backup_sessions enable row level security;
revoke all on public.mc_lesson_live_backups,public.mc_lesson_live_backup_sessions from public,anon,authenticated;
grant all on public.mc_lesson_live_backups,public.mc_lesson_live_backup_sessions to service_role;
create index if not exists mc_lesson_live_backups_lesson_idx on public.mc_lesson_live_backups(lesson_unit_id,created_at desc);
comment on table public.mc_lesson_live_backups is 'Private Google Drive local encoder backup for YouTube live lessons. Retained until YouTube replay verification and lesson linking.';
