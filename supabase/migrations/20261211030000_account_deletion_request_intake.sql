-- Account deletion request intake. Permanent deletion is completed only after
-- dependent educational, safeguarding, audit and financial records are reviewed.
create table if not exists public.mc_account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  requester_user_id uuid references auth.users(id) on delete set null,
  request_channel text not null check (request_channel in ('in_app','web')),
  status text not null default 'pending'
    check (status in ('pending','reviewing','completed','denied')),
  requested_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  completed_at timestamptz,
  admin_note text check (admin_note is null or char_length(admin_note) <= 1000),
  constraint mc_account_deletion_request_resolution_check check (
    (status in ('completed','denied') and reviewed_at is not null and reviewed_by is not null)
    or (status in ('pending','reviewing') and completed_at is null)
  )
);
create unique index if not exists mc_account_deletion_one_open_request_per_clinic
  on public.mc_account_deletion_requests(clinic_id)
  where status in ('pending','reviewing');
create index if not exists mc_account_deletion_queue_idx
  on public.mc_account_deletion_requests(status, requested_at desc);
alter table public.mc_account_deletion_requests enable row level security;
revoke all on public.mc_account_deletion_requests from public, anon, authenticated;
grant all on public.mc_account_deletion_requests to service_role;
comment on table public.mc_account_deletion_requests is
  'Private queue of identity-verified account deletion requests. Permanent deletion is handled only after dependent record-retention and anonymisation checks.';
