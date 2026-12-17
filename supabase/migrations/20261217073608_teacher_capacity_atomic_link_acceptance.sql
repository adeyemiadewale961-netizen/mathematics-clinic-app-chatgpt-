create or replace function public.mc_teacher_activate_link_with_capacity(
  p_link_id uuid,
  p_teacher_clinic_id text
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_profile_capacity integer;
  v_default_capacity integer;
  v_capacity integer;
  v_active_count integer;
  v_updated integer;
begin
  select p.mentee_capacity
    into v_profile_capacity
    from public.mc_teacher_profiles p
    join public.mc_clinic_auth_identities i
      on i.user_id = p.user_id
     and i.identity_kind = 'phone_pin'
   where i.clinic_id = p_teacher_clinic_id
   for update of p;

  select default_capacity into v_default_capacity
    from public.mc_teacher_capacity_settings where id = true;
  v_capacity := coalesce(v_profile_capacity, v_default_capacity, 20);

  select count(*)::integer into v_active_count
    from public.mc_teacher_student_links
   where teacher_clinic_id = p_teacher_clinic_id and status = 'active';
  if v_active_count >= v_capacity then
    return jsonb_build_object('ok', false, 'reason', 'capacity_reached', 'capacity', v_capacity);
  end if;

  update public.mc_teacher_student_links
     set status = 'active', confirmed_at = now(), updated_at = now()
   where id = p_link_id and teacher_clinic_id = p_teacher_clinic_id and status = 'pending_confirmation';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then
    return jsonb_build_object('ok', false, 'reason', 'request_not_pending', 'capacity', v_capacity);
  end if;
  return jsonb_build_object('ok', true, 'capacity', v_capacity);
end;
$$;

revoke all on function public.mc_teacher_activate_link_with_capacity(uuid, text) from public, anon, authenticated;
grant execute on function public.mc_teacher_activate_link_with_capacity(uuid, text) to service_role;
