create table if not exists public.mc_family_link_attempts (
  id uuid primary key default gen_random_uuid(),
  student_user_id uuid not null,
  attempted_at timestamptz not null default now(),
  succeeded boolean not null default false,
  error_code text
);
create index if not exists mc_family_link_attempts_recent_idx
  on public.mc_family_link_attempts(student_user_id, attempted_at desc);
alter table public.mc_family_link_attempts enable row level security;
revoke all on public.mc_family_link_attempts from anon, authenticated;

create table if not exists public.mc_family_support_requests (
  id uuid primary key default gen_random_uuid(),
  requester_user_id uuid not null,
  requester_clinic_id text,
  category text not null default 'family_link',
  message text not null check (length(message) between 5 and 2000),
  status text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  created_at timestamptz not null default now()
);
create index if not exists mc_family_support_requests_open_idx
  on public.mc_family_support_requests(status, created_at desc);
alter table public.mc_family_support_requests enable row level security;
revoke all on public.mc_family_support_requests from anon, authenticated;
