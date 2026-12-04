-- Mathematics Clinic: account-owner security alerts for repeated login attempts.
-- SOURCE ONLY. Apply only after explicit owner approval and staging review.
-- Stores masked identifiers only; never stores PINs, hashes, access tokens, or full attacker contact details.

create table if not exists public.mc_clinic_security_notifications (
  id uuid primary key default gen_random_uuid(),
  clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  event_type text not null check (event_type in ('pin_verification_failed', 'pin_login_locked')),
  attempted_user_id uuid references auth.users(id) on delete set null,
  attempted_phone_masked text,
  attempted_email_masked text,
  failed_attempt_count integer not null default 1 check (failed_attempt_count between 1 and 5),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

alter table public.mc_clinic_security_notifications enable row level security;
revoke all on public.mc_clinic_security_notifications from public, anon, authenticated;
grant all on public.mc_clinic_security_notifications to service_role;

create index if not exists mc_clinic_security_notifications_inbox_idx
  on public.mc_clinic_security_notifications (clinic_id, created_at desc);

-- Wrap the existing serialized failure counter, audit event, and notification
-- insert in one transaction. Only trusted Edge Functions can execute this RPC.
create or replace function public.mc_clinic_record_pin_failure_with_alert(
  p_clinic_id text,
  p_actor_user_id uuid,
  p_attempted_phone_masked text,
  p_attempted_email_masked text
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
    (clinic_id, event_type, attempted_user_id, attempted_phone_masked,
     attempted_email_masked, failed_attempt_count, locked_until)
  values
    (p_clinic_id, v_action, p_actor_user_id, p_attempted_phone_masked,
     p_attempted_email_masked, coalesce(v_attempt_count, 1), v_locked_until);

  return jsonb_build_object(
    'locked_until', v_locked_until,
    'failed_attempt_count', coalesce(v_attempt_count, 1)
  );
end;
$$;

revoke all on function public.mc_clinic_record_pin_failure_with_alert(text, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.mc_clinic_record_pin_failure_with_alert(text, uuid, text, text)
  to service_role;

comment on table public.mc_clinic_security_notifications is
  'Private owner-facing login security inbox. Only masked attempted contact details are stored; delivery is through authenticated enrolled devices.';
