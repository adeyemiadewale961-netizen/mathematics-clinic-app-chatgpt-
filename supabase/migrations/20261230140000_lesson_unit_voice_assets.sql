create table if not exists public.mc_lesson_unit_voice_assets (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  lesson_unit_id uuid not null references public.mc_lesson_units(id) on delete cascade,
  drive_file_id text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  created_at timestamptz not null default now()
);
alter table public.mc_lesson_unit_voice_assets enable row level security;
revoke all on public.mc_lesson_unit_voice_assets from public,anon,authenticated;
grant all on public.mc_lesson_unit_voice_assets to service_role;
create index if not exists mc_lesson_unit_voice_assets_unit_idx on public.mc_lesson_unit_voice_assets(lesson_unit_id,created_at);
comment on table public.mc_lesson_unit_voice_assets is 'Private Google Drive voice notes attached to Director lesson sequence blocks.';
