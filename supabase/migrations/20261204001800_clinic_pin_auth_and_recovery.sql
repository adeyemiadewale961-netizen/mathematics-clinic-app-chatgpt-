-- Mathematics Clinic: secure PIN authentication and recovery foundation.
-- SOURCE ONLY. Do not apply to staging or production without separate owner approval.
-- This migration creates private server-only records. It does not import accounts,
-- enroll PINs, link identities, send OTPs, or change any existing user session.

-- A Clinic account may be used from more than one device. Each device has its own
-- Supabase Auth identity; a verified PIN is required before linking it to the
-- Director-approved central Clinic account.
create table if not exists public.mc_clinic_auth_identities (
  clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  identity_kind text not null check (identity_kind in ('google_pin', 'phone_pin')),
  created_at timestamptz not null default now(),
  last_verified_at timestamptz not null default now(),
  primary key (clinic_id, user_id),
  unique (user_id)
);

alter table public.mc_clinic_auth_identities enable row level security;
revoke all on public.mc_clinic_auth_identities from public, anon, authenticated;
grant all on public.mc_clinic_auth_identities to service_role;

create index if not exists mc_clinic_auth_identities_clinic_idx
  on public.mc_clinic_auth_identities (clinic_id);

-- No OTP values, PINs, hashes, or security answers are stored in recovery requests.
create table if not exists public.mc_clinic_pin_recovery_requests (
  id uuid primary key default gen_random_uuid(),
  clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  requester_user_id uuid references auth.users(id) on delete set null,
  recovery_method text not null check (recovery_method in ('email_otp', 'administrator')),
  status text not null default 'pending'
    check (status in ('pending', 'in_review', 'completed', 'denied')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete restrict,
  admin_note text check (admin_note is null or length(admin_note) <= 1000),
  constraint mc_clinic_pin_recovery_resolution_check check (
    (status in ('completed', 'denied') and resolved_at is not null and resolved_by is not null)
    or (status in ('pending', 'in_review') and resolved_at is null and resolved_by is null)
  )
);

alter table public.mc_clinic_pin_recovery_requests enable row level security;
revoke all on public.mc_clinic_pin_recovery_requests from public, anon, authenticated;
grant all on public.mc_clinic_pin_recovery_requests to service_role;

create index if not exists mc_clinic_pin_recovery_queue_idx
  on public.mc_clinic_pin_recovery_requests (status, created_at);

-- Append-only audit events. Metadata is deliberately limited to non-secret facts.
create table if not exists public.mc_clinic_pin_security_audit (
  id uuid primary key default gen_random_uuid(),
  clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action in (
    'pin_login_succeeded',
    'pin_login_locked',
    'email_recovery_requested',
    'email_otp_verified',
    'pin_reset_by_email',
    'admin_recovery_requested',
    'pin_reset_by_admin'
  )),
  recovery_request_id uuid references public.mc_clinic_pin_recovery_requests(id) on delete restrict,
  created_at timestamptz not null default now()
);

alter table public.mc_clinic_pin_security_audit enable row level security;
revoke all on public.mc_clinic_pin_security_audit from public, anon, authenticated;
grant all on public.mc_clinic_pin_security_audit to service_role;

create index if not exists mc_clinic_pin_security_audit_clinic_idx
  on public.mc_clinic_pin_security_audit (clinic_id, created_at desc);

-- Per-account throttling is serialized in PostgreSQL so simultaneous requests
-- cannot bypass the lockout by racing the Edge Function.
create table if not exists public.mc_clinic_pin_attempt_limits (
  clinic_id text primary key references public.mc_clinic_accounts(clinic_id) on delete cascade,
  failed_attempts integer not null default 0 check (failed_attempts between 0 and 5),
  window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.mc_clinic_pin_attempt_limits enable row level security;
revoke all on public.mc_clinic_pin_attempt_limits from public, anon, authenticated;
grant all on public.mc_clinic_pin_attempt_limits to service_role;

create or replace function public.mc_clinic_record_pin_failure(p_clinic_id text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_locked_until timestamptz;
begin
  insert into public.mc_clinic_pin_attempt_limits (clinic_id, failed_attempts, window_started_at)
  values (p_clinic_id, 1, now())
  on conflict (clinic_id) do update
    set failed_attempts = case
          when public.mc_clinic_pin_attempt_limits.locked_until > now()
            then public.mc_clinic_pin_attempt_limits.failed_attempts
          when public.mc_clinic_pin_attempt_limits.window_started_at < now() - interval '15 minutes'
            then 1
          else least(5, public.mc_clinic_pin_attempt_limits.failed_attempts + 1)
        end,
        window_started_at = case
          when public.mc_clinic_pin_attempt_limits.window_started_at < now() - interval '15 minutes'
            then now()
          else public.mc_clinic_pin_attempt_limits.window_started_at
        end,
        locked_until = case
          when public.mc_clinic_pin_attempt_limits.locked_until > now()
            then public.mc_clinic_pin_attempt_limits.locked_until
          when public.mc_clinic_pin_attempt_limits.window_started_at < now() - interval '15 minutes'
            then null
          when public.mc_clinic_pin_attempt_limits.failed_attempts + 1 >= 5
            then now() + interval '15 minutes'
          else null
        end,
        updated_at = now()
    returning locked_until into v_locked_until;

  return v_locked_until;
end;
$$;

create or replace function public.mc_clinic_clear_pin_failures(p_clinic_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.mc_clinic_pin_attempt_limits
  where clinic_id = p_clinic_id;
$$;

revoke all on function public.mc_clinic_record_pin_failure(text) from public, anon, authenticated;
revoke all on function public.mc_clinic_clear_pin_failures(text) from public, anon, authenticated;
grant execute on function public.mc_clinic_record_pin_failure(text) to service_role;
grant execute on function public.mc_clinic_clear_pin_failures(text) to service_role;

-- Prevent edits/deletes to the security audit trail, including by ordinary admins.
create or replace function public.mc_reject_pin_security_audit_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Clinic PIN security audit records are immutable'
    using errcode = '55000';
end;
$$;

drop trigger if exists mc_clinic_pin_security_audit_immutable
  on public.mc_clinic_pin_security_audit;
create trigger mc_clinic_pin_security_audit_immutable
before update or delete on public.mc_clinic_pin_security_audit
for each row execute function public.mc_reject_pin_security_audit_mutation();

comment on table public.mc_clinic_auth_identities is
  'Server-only links between Supabase Auth device identities and Director-approved Clinic accounts. PIN verification is required before linking.';
comment on table public.mc_clinic_pin_recovery_requests is
  'Private PIN recovery queue. Stores workflow state only; never stores OTPs, PINs, hashes, or security answers.';
comment on table public.mc_clinic_pin_security_audit is
  'Append-only, server-only audit trail for Clinic PIN authentication and recovery.';
comment on table public.mc_clinic_pin_attempt_limits is
  'Server-only atomic PIN throttling: five failed attempts in a 15-minute window trigger a 15-minute lock.';
