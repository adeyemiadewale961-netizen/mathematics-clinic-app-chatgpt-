create or replace function public.mc_set_student_parent_phone(p_student_user_id uuid, p_parent_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_child_id text;
  v_parent_id text;
  v_phone text;
  v_matches integer;
  v_child_dob date;
  v_parent_dob date;
begin
  if p_student_user_id is null then
    raise exception 'A signed-in student account is required' using errcode = '42501';
  end if;
  select a.clinic_id,
         case when a.birth_year between 1900 and extract(year from now())::integer
                   and a.birth_month between 1 and 12 and a.birth_day between 1 and 31
              then make_date(a.birth_year::integer,a.birth_month::integer,a.birth_day::integer) end
    into v_child_id, v_child_dob
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
  where i.user_id = p_student_user_id and i.identity_kind = 'phone_pin'
    and a.account_role = 'student' and a.account_status = 'active';
  if v_child_id is null then
    raise exception 'Only a signed-in student can add a parent phone number' using errcode = '42501';
  end if;
  v_phone := regexp_replace(coalesce(p_parent_phone, ''), '[^0-9]', '', 'g');
  if length(v_phone) = 0 then
    delete from public.mc_parent_child_links where child_clinic_id = v_child_id;
    update public.mc_clinic_accounts set parent_phone = null, updated_at = now() where clinic_id = v_child_id;
    return jsonb_build_object('ok', true, 'linked', false, 'student_clinic_id', v_child_id);
  end if;
  if length(v_phone) < 8 or length(v_phone) > 15 then
    raise exception 'Enter a valid parent phone number' using errcode = '22023';
  end if;
  select count(*), min(a.clinic_id) into v_matches, v_parent_id
  from public.mc_clinic_accounts a
  where a.account_role = 'parent' and a.account_status = 'active'
    and regexp_replace(coalesce(a.phone, ''), '[^0-9]', '', 'g') = v_phone;
  if v_matches = 0 then
    raise exception 'No active parent account uses this phone number yet' using errcode = 'P0002';
  elsif v_matches > 1 then
    raise exception 'More than one parent account uses this number; contact the Clinic for account matching' using errcode = '21000';
  end if;
  select case when a.birth_year between 1900 and extract(year from now())::integer
                   and a.birth_month between 1 and 12 and a.birth_day between 1 and 31
              then make_date(a.birth_year::integer,a.birth_month::integer,a.birth_day::integer) end
    into v_parent_dob
  from public.mc_clinic_accounts a
  where a.clinic_id = v_parent_id and a.account_role = 'parent' and a.account_status = 'active';
  if v_child_dob is null or v_parent_dob is null then
    raise exception 'The date of birth on one of these accounts must be verified before linking. Contact Customer Care.' using errcode = '22023';
  end if;
  if v_parent_dob > (v_child_dob - interval '12 years')::date then
    raise exception 'The parent account must be at least 12 years older than the student. Contact Customer Care if the details are incorrect.' using errcode = '22023';
  end if;
  insert into public.mc_parent_child_links(child_clinic_id, parent_clinic_id, linked_by)
  values (v_child_id, v_parent_id, p_student_user_id)
  on conflict (child_clinic_id) do update
    set parent_clinic_id = excluded.parent_clinic_id, linked_by = excluded.linked_by, linked_at = now();
  update public.mc_clinic_accounts set parent_phone = v_phone, updated_at = now() where clinic_id = v_child_id;
  return jsonb_build_object('ok', true, 'linked', true, 'parent_clinic_id', v_parent_id, 'student_clinic_id', v_child_id);
end;
$$;

create or replace function public.mc_notify_parent_link_interest()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_child_id text;
  v_request_id uuid;
begin
  if new.account_role <> 'parent'
     or coalesce(new.wants_to_link_children, false) is not true
     or nullif(trim(coalesce(new.requested_child_clinic_id, '')), '') is null then
    return new;
  end if;
  v_child_id := upper(regexp_replace(new.requested_child_clinic_id, '[[:space:]]+', '', 'g'));
  if v_child_id !~ '^MCS[0-9]{2,8}$' then return new; end if;
  insert into public.mc_parent_link_interest_requests(parent_clinic_id, requested_child_clinic_id)
  values (new.clinic_id, v_child_id) returning id into v_request_id;
  insert into public.mc_notifications(user_id, category, title, body, payload, scheduled_for, idempotency_key)
  select distinct ur.user_id, 'family_link', 'Parent requested child-link assistance',
    new.full_name || ' (' || new.clinic_id || ') wants to link student ' || v_child_id || '. Please contact the parent and guide the verified linking process.',
    jsonb_build_object('type','parent_link_interest','request_id',v_request_id,'parent_clinic_id',new.clinic_id,'student_clinic_id',v_child_id),
    now(), 'parent-link-interest:' || v_request_id::text || ':' || ur.user_id::text
  from public.user_roles ur
  where ur.role in ('director','lead','lead_admin','admin')
  on conflict (idempotency_key) do nothing;
  return new;
end;
$$;
