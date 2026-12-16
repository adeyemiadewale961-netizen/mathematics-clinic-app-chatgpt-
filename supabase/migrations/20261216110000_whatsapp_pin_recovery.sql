-- WhatsApp OTP PIN recovery with administrator fallback.
-- OTPs are hashed, short-lived, rate-limited, and never exposed to administrators.
alter table public.mc_clinic_pin_recovery_requests
  drop constraint if exists mc_clinic_pin_recovery_requests_recovery_method_check;
alter table public.mc_clinic_pin_recovery_requests
  add constraint mc_clinic_pin_recovery_requests_recovery_method_check
  check (recovery_method in ('email_otp','whatsapp_otp','administrator'));
alter table public.mc_clinic_pin_recovery_requests
  drop constraint if exists mc_clinic_pin_recovery_resolution_check;
alter table public.mc_clinic_pin_recovery_requests
  add constraint mc_clinic_pin_recovery_resolution_check check (
    (status in ('completed','denied') and resolved_at is not null and
      (resolved_by is not null or (status='completed' and recovery_method='whatsapp_otp')))
    or (status in ('pending','in_review') and resolved_at is null and resolved_by is null)
  );
alter table public.mc_clinic_pin_recovery_requests
  add column if not exists recovery_phone text,
  add column if not exists delivery_status text not null default 'not_applicable'
    check (delivery_status in ('not_applicable','queued','sent','failed','unavailable'));

create table if not exists public.mc_clinic_pin_recovery_challenges (
  id uuid primary key default gen_random_uuid(),
  recovery_request_id uuid not null references public.mc_clinic_pin_recovery_requests(id) on delete cascade,
  clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  phone_e164 text not null,
  otp_hash text not null,
  status text not null default 'pending' check (status in ('pending','sent','failed','verified','expired')),
  attempts integer not null default 0 check (attempts between 0 and 5),
  expires_at timestamptz not null,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.mc_clinic_pin_recovery_challenges enable row level security;
revoke all on public.mc_clinic_pin_recovery_challenges from public, anon, authenticated;
grant all on public.mc_clinic_pin_recovery_challenges to service_role;
create index if not exists mc_clinic_pin_recovery_challenges_phone_idx
  on public.mc_clinic_pin_recovery_challenges (phone_e164, created_at desc);
create index if not exists mc_clinic_pin_recovery_challenges_expiry_idx
  on public.mc_clinic_pin_recovery_challenges (expires_at);

alter table public.mc_clinic_pin_security_audit
  drop constraint if exists mc_clinic_pin_security_audit_action_check;
alter table public.mc_clinic_pin_security_audit
  add constraint mc_clinic_pin_security_audit_action_check
  check (action in (
    'pin_login_succeeded','pin_login_locked','pin_verification_failed','identity_mismatch',
    'device_enrolled','pin_enrollment_completed','phone_account_registered','email_recovery_requested',
    'email_otp_verified','pin_reset_by_email','admin_recovery_requested','pin_reset_by_admin',
    'director_lead_desk_unlock_succeeded','pin_reset_by_whatsapp','whatsapp_recovery_requested',
    'whatsapp_otp_verified','whatsapp_delivery_failed'
  ));

create or replace function public.mc_consume_pin_recovery_otp(
  p_challenge_id uuid,
  p_candidate_hash text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_challenge public.mc_clinic_pin_recovery_challenges%rowtype;
begin
  select * into v_challenge
  from public.mc_clinic_pin_recovery_challenges
  where id = p_challenge_id
  for update;

  if not found then return 'invalid'; end if;
  if v_challenge.status in ('verified','failed','expired') then return v_challenge.status; end if;
  if v_challenge.expires_at <= now() then
    update public.mc_clinic_pin_recovery_challenges set status='expired' where id=p_challenge_id;
    return 'expired';
  end if;
  if v_challenge.attempts >= 5 then
    update public.mc_clinic_pin_recovery_challenges set status='failed' where id=p_challenge_id;
    return 'locked';
  end if;
  if v_challenge.otp_hash <> p_candidate_hash then
    update public.mc_clinic_pin_recovery_challenges
      set attempts = least(5, attempts + 1),
          status = case when attempts + 1 >= 5 then 'failed' else status end
      where id=p_challenge_id;
    return 'incorrect';
  end if;
  update public.mc_clinic_pin_recovery_challenges
    set status='verified', verified_at=now()
    where id=p_challenge_id;
  return 'verified';
end;
$$;
revoke all on function public.mc_consume_pin_recovery_otp(uuid,text) from public, anon, authenticated;
grant execute on function public.mc_consume_pin_recovery_otp(uuid,text) to service_role;

comment on table public.mc_clinic_pin_recovery_challenges is
  'Private short-lived WhatsApp OTP challenges. Stores only a one-way OTP hash, never the OTP or a PIN.';
