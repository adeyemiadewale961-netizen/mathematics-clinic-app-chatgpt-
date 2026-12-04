-- Mathematics Clinic: private owner reports and admin-only contact details.
-- SOURCE ONLY. Review and stage-test before any separately approved deployment.
-- The owner inbox never receives attempted contact details. Only authorised global
-- Directors and global Admins can read the verified attempted phone number.

alter table public.mc_clinic_security_notifications
  add column if not exists attempted_phone text;

alter table public.mc_clinic_security_notifications
  drop column if exists attempted_phone_masked,
  drop column if exists attempted_email_masked;

drop function if exists public.mc_clinic_record_pin_failure_with_alert(text, uuid, text, text);

create or replace function public.mc_clinic_record_pin_failure_with_alert(
  p_clinic_id text,
  p_actor_user_id uuid,
  p_attempted_phone text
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
    (clinic_id, event_type, attempted_user_id, attempted_phone,
     failed_attempt_count, locked_until)
  values
    (p_clinic_id, v_action, p_actor_user_id, p_attempted_phone,
     coalesce(v_attempt_count, 1), v_locked_until);

  return jsonb_build_object(
    'locked_until', v_locked_until,
    'failed_attempt_count', coalesce(v_attempt_count, 1)
  );
end;
$$;

revoke all on function public.mc_clinic_record_pin_failure_with_alert(text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.mc_clinic_record_pin_failure_with_alert(text, uuid, text)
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
  'Private verified phone identifier for authorised administrator investigation only. Never returned by the owner inbox endpoint.';
comment on table public.mc_clinic_security_reports is
  'Private one-tap owner reports of suspicious login attempts. Only global Directors, Leads, and Admins may read the report queue and attempted phone details.';
