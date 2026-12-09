create table if not exists public.mc_question_scan_assets (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  scan_batch_id uuid not null,
  drive_file_id text not null unique,
  file_name text not null,
  mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp')),
  size_bytes bigint not null check (size_bytes > 0),
  related_question_ids uuid[] not null default '{}'::uuid[],
  created_at timestamptz not null default now(),
  unique(owner_user_id, scan_batch_id)
);
alter table public.mc_question_scan_assets enable row level security;
revoke all on public.mc_question_scan_assets from public, anon, authenticated;
grant all on public.mc_question_scan_assets to service_role;
create index if not exists mc_question_scan_assets_owner_created_idx
  on public.mc_question_scan_assets(owner_user_id, created_at desc);
