alter table public.mc_clinic_accounts
  add column if not exists academic_track text
  check (academic_track is null or academic_track in ('Science','Commercial','Arts'));

alter table public.user_profiles
  add column if not exists academic_track text
  check (academic_track is null or academic_track in ('Science','Commercial','Arts'));

create or replace function public.mc_register_phone_pin_account_with_track(
  p_user_id uuid,
  p_role text,
  p_full_name text,
  p_phone text,
  p_email text,
  p_gender text,
  p_salutation text,
  p_age smallint,
  p_birth_year smallint,
  p_birth_day smallint,
  p_birth_month smallint,
  p_academic_level smallint,
  p_academic_track text,
  p_state text,
  p_country text,
  p_pin_hash text
)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  v_result jsonb;
  v_track text;
  v_clinic_id text;
begin
  if p_role = 'student' and p_academic_level = 3 then
    if p_academic_track not in ('Science','Commercial','Arts') then
      raise exception 'Level 3 students must choose Science, Commercial or Arts'
        using errcode='22023';
    end if;
    v_track := p_academic_track;
  else
    if p_academic_track is not null then
      raise exception 'Academic track is only valid for Level 3 student accounts'
        using errcode='22023';
    end if;
    v_track := null;
  end if;

  v_result := public.mc_register_phone_pin_account(
    p_user_id, p_role, p_full_name, p_phone, p_email, p_gender,
    p_salutation, p_age, p_birth_year, p_birth_day, p_birth_month,
    p_academic_level, p_state, p_country, p_pin_hash
  );
  v_clinic_id := v_result ->> 'clinic_id';

  update public.mc_clinic_accounts
    set academic_track = v_track
    where clinic_id = v_clinic_id;
  update public.user_profiles
    set academic_track = v_track
    where user_id = p_user_id;

  return v_result;
end;
$$;

revoke all on function public.mc_register_phone_pin_account_with_track(
  uuid,text,text,text,text,text,text,smallint,smallint,smallint,smallint,smallint,text,text,text,text
) from public, anon, authenticated;
grant execute on function public.mc_register_phone_pin_account_with_track(
  uuid,text,text,text,text,text,text,smallint,smallint,smallint,smallint,smallint,text,text,text,text
) to service_role;

drop function if exists public.mc_ttt_list_children();
create function public.mc_ttt_list_children()
returns table(
  child_user_id uuid,
  clinic_id text,
  full_name text,
  academic_level smallint,
  academic_track text
)
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  v_parent_clinic_id text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode='42501';
  end if;

  select a.clinic_id into v_parent_clinic_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
  where i.user_id=auth.uid()
    and i.identity_kind='phone_pin'
    and a.account_role='parent'
    and a.account_status='active'
  limit 1;

  if v_parent_clinic_id is null then
    raise exception 'Parent account required' using errcode='42501';
  end if;

  return query
  select ci.user_id,c.clinic_id,c.full_name,c.academic_level,c.academic_track
  from public.mc_parent_child_links l
  join public.mc_clinic_accounts c
    on c.clinic_id=l.child_clinic_id and c.account_status='active'
  join public.mc_clinic_auth_identities ci
    on ci.clinic_id=c.clinic_id and ci.identity_kind='phone_pin'
  where l.parent_clinic_id=v_parent_clinic_id
  order by c.full_name;
end;
$$;

revoke all on function public.mc_ttt_list_children() from public,anon;
grant execute on function public.mc_ttt_list_children() to authenticated;
