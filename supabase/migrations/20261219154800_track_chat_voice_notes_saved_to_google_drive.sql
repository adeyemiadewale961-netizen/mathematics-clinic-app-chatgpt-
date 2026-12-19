create table if not exists public.mc_chat_voice_drive_assets (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null,
  clinic_id text not null,
  account_role text not null,
  drive_file_id text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
alter table public.mc_chat_voice_drive_assets enable row level security;
revoke all on public.mc_chat_voice_drive_assets from public, anon, authenticated;
