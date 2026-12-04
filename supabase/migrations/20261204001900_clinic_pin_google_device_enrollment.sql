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
