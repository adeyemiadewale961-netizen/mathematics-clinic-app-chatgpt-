-- Mathematics Clinic: first secure Google + PIN device enrollment endpoint support.
-- SOURCE ONLY. Do not apply without the owner's separate approval.
-- This adds audit event types needed by the server-side enrollment workflow.
-- It does not import accounts, set a PIN, enroll a device, or alter production data.

alter table public.mc_clinic_pin_security_audit
  drop constraint if exists mc_clinic_pin_security_audit_action_check;

alter table public.mc_clinic_pin_security_audit
  add constraint mc_clinic_pin_security_audit_action_check
  check (action in (
    'pin_login_succeeded',
    'pin_login_locked',
    'pin_verification_failed',
    'device_enrolled',
    'pin_enrollment_completed',
    'email_recovery_requested',
    'email_otp_verified',
    'pin_reset_by_email',
    'admin_recovery_requested',
    'pin_reset_by_admin'
  ));

comment on constraint mc_clinic_pin_security_audit_action_check
  on public.mc_clinic_pin_security_audit is
  'Permitted non-secret events recorded by trusted Clinic PIN and recovery workflows.';

-- Link the verified device and write its audit event in one transaction.
create or replace function public.mc_clinic_enroll_device_identity(
  p_clinic_id text,
  p_user_id uuid,
  p_identity_kind text,
  p_audit_action text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_identity_kind <> 'google_pin'
     or p_audit_action not in ('device_enrolled', 'pin_enrollment_completed') then
    raise exception 'Unsupported device enrollment event'
      using errcode = '22023';
  end if;

  insert into public.mc_clinic_auth_identities
    (clinic_id, user_id, identity_kind, last_verified_at)
  values
    (p_clinic_id, p_user_id, p_identity_kind, now())
  on conflict (clinic_id, user_id) do update
    set last_verified_at = now();

  insert into public.mc_clinic_pin_security_audit
    (clinic_id, actor_user_id, action)
  values
    (p_clinic_id, p_user_id, p_audit_action);

  return jsonb_build_object('ok', true, 'clinic_id', p_clinic_id);
end;
$$;

revoke all on function public.mc_clinic_enroll_device_identity(text, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.mc_clinic_enroll_device_identity(text, uuid, text, text)
  to service_role;

comment on function public.mc_clinic_enroll_device_identity(text, uuid, text, text) is
  'Trusted server-only transaction: enroll one verified Auth identity and append its audit event atomically.';
