create table if not exists public.mc_user_drive_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  google_email text not null,
  refresh_token_ciphertext text not null,
  encryption_iv text not null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.mc_user_drive_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.mc_user_file_backups (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  source_kind text not null check (source_kind in ('chat_voice','care_voice','advert_video')),
  source_drive_file_id text not null,
  backup_drive_file_id text not null,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique(owner_user_id, source_kind, source_drive_file_id)
);
alter table public.mc_user_drive_connections enable row level security;
alter table public.mc_user_drive_oauth_states enable row level security;
alter table public.mc_user_file_backups enable row level security;
revoke all on public.mc_user_drive_connections from public, anon, authenticated;
revoke all on public.mc_user_drive_oauth_states from public, anon, authenticated;
revoke all on public.mc_user_file_backups from public, anon, authenticated;
grant all on public.mc_user_drive_connections to service_role;
grant all on public.mc_user_drive_oauth_states to service_role;
grant all on public.mc_user_file_backups to service_role;
create index if not exists mc_user_drive_oauth_states_expiry_idx on public.mc_user_drive_oauth_states(expires_at);
create index if not exists mc_user_file_backups_owner_idx on public.mc_user_file_backups(owner_user_id, created_at desc);
