-- Mathematics Clinic: private owner reports and admin-only contact details.
-- SOURCE ONLY. Review and stage-test before any separately approved deployment.
-- The owner inbox never receives attempted contact details. Only authorised global
-- Directors, Leads, and Admins with a global role can read the attempted phone number and its verification status.

alter table public.mc_clinic_security_notifications
  add column if not exists attempted_phone text,
  add column if not exists attempted_phone_verified boolean not null default false;

-- Keep the legacy masked contact columns so historical security records remain intact.
-- New reports use the full attempted_phone field with an explicit verification flag.

-- The prior migration constrained notification event types to PIN failures only.
-- Permit the separately throttled identity-mismatch alert as its own event.
alter table public.mc_clinic_security_notifications
  drop constraint if exists mc_clinic_security_notifications_event_type_check;
alter table public.mc_clinic_security_notifications
  add constraint mc_clinic_security_notifications_event_type_check
  check (event_type in ('pin_verification_failed', 'pin_login_locked', 'identity_mismatch'));

-- The original audit action constraint predates failed-login notifications.
-- Add the failed-attempt action before the alert RPC writes to the audit trail.
alter table public.mc_clinic_pin_security_audit
  drop constraint if exists mc_clinic_pin_security_audit_action_check;
alter table public.mc_clinic_pin_security_audit
  add constraint mc_clinic_pin_security_audit_action_check
  check (action in (
    'pin_login_succeeded',
    'pin_login_locked',
    'pin_verification_failed',
    'identity_mismatch',
    'device_enrolled',
    'pin_enrollment_completed',
    'email_recovery_requested',
    'email_otp_verified',
    'pin_reset_by_email',
    'admin_recovery_requested',
    'pin_reset_by_admin'
  ));

drop function if exists public.mc_clinic_record_pin_failure_with_alert(text, uuid, text, text);
drop function if exists public.mc_clinic_record_pin_failure_with_alert(text, uuid, text);

create or replace function public.mc_clinic_record_pin_failure_with_alert(
  p_clinic_id text,
  p_actor_user_id uuid,
  p_attempted_phone text,
  p_attempted_phone_verified boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_locked_until timestamptz;
  v_attempt_count integer;
  v_action text;
begin
  v_locked_until := public.mc_clinic_record_pin_failure(p_clinic_id);

  select failed_attempts into v_attempt_count
  from public.mc_clinic_pin_attempt_limits
  where clinic_id = p_clinic_id;

  v_action := case when v_locked_until is not null then 'pin_login_locked'
                   else 'pin_verification_failed' end;

  insert into public.mc_clinic_pin_security_audit
    (clinic_id, actor_user_id, action)
  values (p_clinic_id, p_actor_user_id, v_action);

  insert into public.mc_clinic_security_notifications
    (clinic_id, event_type, attempted_user_id, attempted_phone, attempted_phone_verified,
     failed_attempt_count, locked_until)
  values
    (p_clinic_id, v_action, p_actor_user_id, p_attempted_phone, coalesce(p_attempted_phone_verified, false),
     coalesce(v_attempt_count, 1), v_locked_until);

  return jsonb_build_object(
    'locked_until', v_locked_until,
    'failed_attempt_count', coalesce(v_attempt_count, 1)
  );
end;
$$;

revoke all on function public.mc_clinic_record_pin_failure_with_alert(text, uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.mc_clinic_record_pin_failure_with_alert(text, uuid, text, boolean)
  to service_role;

drop function if exists public.mc_clinic_record_identity_mismatch_alert(text, uuid, text);

-- A mismatched Google identity is suspicious, but must not let an outsider
-- lock the victim's real PIN by repeatedly submitting the Clinic ID. Record it
-- separately with per-identity and per-Clinic alert throttles; do not touch the
-- actual PIN lockout counter.
create or replace function public.mc_clinic_record_identity_mismatch_alert(
  p_clinic_id text,
  p_actor_user_id uuid,
  p_attempted_phone text,
  p_attempted_phone_verified boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_attempts integer;
  v_clinic_attempts integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_clinic_id, 0));

  select count(*)::integer into v_actor_attempts
  from public.mc_clinic_security_notifications
  where clinic_id = p_clinic_id
    and attempted_user_id = p_actor_user_id
    and created_at > now() - interval '15 minutes';

  select count(*)::integer into v_clinic_attempts
  from public.mc_clinic_security_notifications
  where clinic_id = p_clinic_id
    and created_at > now() - interval '15 minutes';

  if coalesce(v_actor_attempts, 0) >= 5 or coalesce(v_clinic_attempts, 0) >= 20 then
    return jsonb_build_object('recorded', false, 'suppressed', true);
  end if;

  insert into public.mc_clinic_pin_security_audit
    (clinic_id, actor_user_id, action)
  values (p_clinic_id, p_actor_user_id, 'identity_mismatch');

  insert into public.mc_clinic_security_notifications
    (clinic_id, event_type, attempted_user_id, attempted_phone, attempted_phone_verified, failed_attempt_count)
  values (
    p_clinic_id,
    'identity_mismatch',
    p_actor_user_id,
    p_attempted_phone,
    coalesce(p_attempted_phone_verified, false),
    least(5, coalesce(v_actor_attempts, 0) + 1)
  );

  return jsonb_build_object(
    'recorded', true,
    'failed_attempt_count', least(5, coalesce(v_actor_attempts, 0) + 1)
  );
end;
$$;

revoke all on function public.mc_clinic_record_identity_mismatch_alert(text, uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.mc_clinic_record_identity_mismatch_alert(text, uuid, text, boolean)
  to service_role;

create table if not exists public.mc_clinic_security_reports (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null unique
    references public.mc_clinic_security_notifications(id) on delete restrict,
  clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  reported_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'reviewed')),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz
);

alter table public.mc_clinic_security_reports enable row level security;
revoke all on public.mc_clinic_security_reports from public, anon, authenticated;
grant all on public.mc_clinic_security_reports to service_role;

create index if not exists mc_clinic_security_reports_queue_idx
  on public.mc_clinic_security_reports (status, created_at desc);

comment on column public.mc_clinic_security_notifications.attempted_phone is
  'Private attempted phone for authorised administrator investigation only. Verification status is stored separately; never returned by the owner inbox endpoint.';
comment on table public.mc_clinic_security_reports is
  'Private one-tap owner reports of suspicious login attempts. Only global Directors, Leads, and Admins may read the report queue and attempted phone details.';
