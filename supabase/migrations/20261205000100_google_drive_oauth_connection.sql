-- Google Drive OAuth connection for the first Mathematics Clinic vault.
-- Review and apply through the normal Supabase migration process; this file does not run itself.
create table if not exists public.mc_google_drive_connection (
  singleton boolean primary key default true check (singleton),
  google_email text not null,
  refresh_token_ciphertext text not null,
  encryption_iv text not null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mc_google_drive_oauth_states (
  state_hash text primary key,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.mc_google_drive_connection enable row level security;
alter table public.mc_google_drive_oauth_states enable row level security;
revoke all on public.mc_google_drive_connection from anon, authenticated;
revoke all on public.mc_google_drive_oauth_states from anon, authenticated;

create index if not exists mc_google_drive_oauth_states_expiry_idx
  on public.mc_google_drive_oauth_states (expires_at);

-- Explicitly reserve connection/state access for trusted Edge Functions.
grant all on public.mc_google_drive_connection to service_role;
grant all on public.mc_google_drive_oauth_states to service_role;
