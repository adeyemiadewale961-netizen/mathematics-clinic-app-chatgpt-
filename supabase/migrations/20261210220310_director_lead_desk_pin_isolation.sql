-- Isolate the Director's Lead Desk credential from all existing PINs.
create table if not exists public.mc_user_pin_credentials (
  user_id uuid not null references auth.users(id) on delete cascade,
  credential_scope text not null check (credential_scope = 'lead_desk'),
  pin_hash text not null check (pin_hash like '$2%'),
  pin_hash_scheme text not null default 'bcrypt' check (pin_hash_scheme = 'bcrypt'),
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, credential_scope)
);
alter table public.mc_user_pin_credentials enable row level security;
revoke all on public.mc_user_pin_credentials from anon, authenticated;
grant all on public.mc_user_pin_credentials to service_role;
alter table public.mc_director_security_answers drop constraint if exists mc_director_security_answers_question_key_check;
alter table public.mc_director_security_answers add constraint mc_director_security_answers_question_key_check
check (question_key = any (array['private_01','private_02','private_03','private_04','private_05','private_06','private_07','private_08']::text[]));
alter table public.mc_director_security_audit drop constraint if exists mc_director_security_audit_action_check;
alter table public.mc_director_security_audit add constraint mc_director_security_audit_action_check
check (action = any (array['security_questions_saved','pin_reset_with_security_questions','password_reset_email_sent','director_private_check_saved','director_lead_desk_pin_setup','director_lead_desk_pin_changed','director_lead_desk_pin_recovered']::text[]));
alter table public.mc_clinic_pin_security_audit drop constraint if exists mc_clinic_pin_security_audit_action_check;
alter table public.mc_clinic_pin_security_audit add constraint mc_clinic_pin_security_audit_action_check
check (action = any (array['pin_login_succeeded','pin_login_locked','pin_verification_failed','identity_mismatch','device_enrolled','pin_enrollment_completed','phone_account_registered','email_recovery_requested','email_otp_verified','pin_reset_by_email','admin_recovery_requested','pin_reset_by_admin','director_lead_desk_unlock_succeeded']::text[]));
comment on table public.mc_user_pin_credentials is 'Per-user scoped credentials; Director Lead Desk PIN is isolated from login and Director Centre credentials.';