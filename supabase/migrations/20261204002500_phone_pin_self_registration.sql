-- Mathematics Clinic: phone + PIN self-registration (no email, Google, SMS, or admin approval).
-- SOURCE ONLY. Review and apply separately; this file does not alter a live database.
-- A short PIN is never used as a Supabase Auth password. Auth receives a random
-- server-generated password; a verified PIN login receives a one-time magic-link
-- token generated server-side and exchanged by the client for a Supabase session.

create or replace function public.mc_register_phone_pin_account(
  p_user_id uuid,
  p_role text,
  p_full_name text,
  p_phone text,
  p_email text,
  p_gender text,
  p_salutation text,
  p_age smallint,
  p_academic_level smallint,
  p_state text,
  p_country text,
  p_pin_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix text;
  v_next bigint;
  v_clinic_id text;
  v_phone text;
begin
  v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  if p_user_id is null
     or p_role is null
     or p_role not in ('student', 'teacher', 'parent')
     or length(btrim(coalesce(p_full_name, ''))) not between 1 and 160
     or length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 8
     or p_gender is null
     or p_gender not in ('Male', 'Female')
     or p_age is null
     or p_age not between 5 and 99
     or p_academic_level is null
     or p_academic_level not in (1, 2, 3)
     or length(btrim(coalesce(p_country, ''))) not between 2 and 100
     or length(coalesce(p_pin_hash, '')) < 30 then
    raise exception 'Registration details are invalid' using errcode = '22023';
  end if;

  if p_role in ('teacher', 'parent') and coalesce(p_salutation, '') not in ('Mr', 'Miss', 'Mrs') then
    raise exception 'A title is required for this account type' using errcode = '22023';
  end if;
  if p_role = 'student' and nullif(p_salutation, '') is not null then
    raise exception 'Student accounts do not use a title' using errcode = '22023';
  end if;

  -- A household phone may be shared by a parent and one or more children.
  -- Clinic ID + the person's own PIN distinguish separate accounts.
  v_prefix := case p_role when 'teacher' then 'MCT' when 'parent' then 'MCP' else 'MCS' end;
  perform pg_advisory_xact_lock(hashtextextended('clinic-id:' || v_prefix, 0));
  select coalesce(max(substring(clinic_id from 4)::bigint), 0) + 1
    into v_next
    from public.mc_clinic_accounts
    where clinic_id like v_prefix || '%';
  v_clinic_id := v_prefix || lpad(v_next::text, 2, '0');

  insert into public.mc_clinic_accounts (
    clinic_id, account_role, full_name, email, phone, gender, salutation,
    age, academic_level, state, country, account_status, pin_hash, pin_hash_scheme, pin_hash_updated_at
  ) values (
    v_clinic_id, p_role, btrim(p_full_name), nullif(lower(btrim(coalesce(p_email, ''))), ''),
    v_phone, p_gender, nullif(p_salutation, ''), p_age, p_academic_level,
    nullif(btrim(coalesce(p_state, '')), ''), btrim(p_country), 'active', p_pin_hash, 'bcrypt', now()
  );

  insert into public.user_profiles (user_id, display_name, phone, state, country)
  values (p_user_id, btrim(p_full_name), v_phone, nullif(btrim(coalesce(p_state, '')), ''), btrim(p_country))
  on conflict (user_id) do update
    set display_name = excluded.display_name,
        phone = excluded.phone,
        state = excluded.state,
        country = excluded.country;

  insert into public.user_roles (user_id, role, branch_id, assigned_by)
  values (p_user_id, p_role, null, null);

  insert into public.mc_clinic_auth_identities (clinic_id, user_id, identity_kind)
  values (v_clinic_id, p_user_id, 'phone_pin');

  insert into public.mc_clinic_pin_security_audit (clinic_id, actor_user_id, action)
  values (v_clinic_id, p_user_id, 'phone_account_registered');

  return jsonb_build_object('ok', true, 'clinic_id', v_clinic_id);
end;
$$;

revoke all on function public.mc_register_phone_pin_account(uuid, text, text, text, text, text, text, smallint, smallint, text, text, text)
  from public, anon, authenticated;
grant execute on function public.mc_register_phone_pin_account(uuid, text, text, text, text, text, text, smallint, smallint, text, text, text)
  to service_role;

alter table public.mc_clinic_pin_security_audit
  drop constraint if exists mc_clinic_pin_security_audit_action_check;

alter table public.mc_clinic_pin_security_audit
  add constraint mc_clinic_pin_security_audit_action_check
  check (action in (
    'pin_login_succeeded', 'pin_login_locked', 'pin_verification_failed', 'identity_mismatch',
    'device_enrolled', 'pin_enrollment_completed', 'phone_account_registered',
    'email_recovery_requested', 'email_otp_verified', 'pin_reset_by_email',
    'admin_recovery_requested', 'pin_reset_by_admin'
  ));

comment on function public.mc_register_phone_pin_account(uuid, text, text, text, text, text, text, smallint, smallint, text, text, text) is
  'Service-role-only self-registration. Creates an active phone+PIN account and standard user role without email, Google, SMS, or administrator approval. Never grants elevated roles.';
