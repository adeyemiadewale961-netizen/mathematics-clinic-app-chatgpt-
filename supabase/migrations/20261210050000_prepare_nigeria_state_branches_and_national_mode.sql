-- Prepare Nigeria's 36 states + FCT for phased branch activation.
-- National mode remains the default; existing users and roles are not reassigned.
alter table public.mc_app_settings
  add column if not exists branch_mode_enabled boolean not null default false;

alter table public.mc_branches
  add column if not exists state_name text,
  add column if not exists is_state_branch boolean not null default false;

insert into public.mc_branches (branch_code, branch_name, state_name, is_state_branch, status, created_by)
values
 ('NG-AB','Abia State','Abia',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-AD','Adamawa State','Adamawa',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-AK','Akwa Ibom State','Akwa Ibom',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-AN','Anambra State','Anambra',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-BA','Bauchi State','Bauchi',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-BY','Bayelsa State','Bayelsa',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-BE','Benue State','Benue',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-BO','Borno State','Borno',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-CR','Cross River State','Cross River',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-DE','Delta State','Delta',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-EB','Ebonyi State','Ebonyi',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-ED','Edo State','Edo',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-EK','Ekiti State','Ekiti',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-EN','Enugu State','Enugu',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-FC','Federal Capital Territory','FCT',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-GO','Gombe State','Gombe',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-IM','Imo State','Imo',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-JI','Jigawa State','Jigawa',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-KD','Kaduna State','Kaduna',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-KN','Kano State','Kano',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-KT','Katsina State','Katsina',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-KE','Kebbi State','Kebbi',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-KO','Kogi State','Kogi',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-KW','Kwara State','Kwara',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-LA','Lagos State','Lagos',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-NA','Nasarawa State','Nasarawa',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-NI','Niger State','Niger',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-OG','Ogun State','Ogun',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-ON','Ondo State','Ondo',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-OS','Osun State','Osun',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-OY','Oyo State','Oyo',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-PL','Plateau State','Plateau',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-RI','Rivers State','Rivers',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-SO','Sokoto State','Sokoto',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-TA','Taraba State','Taraba',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-YO','Yobe State','Yobe',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9'),
 ('NG-ZA','Zamfara State','Zamfara',true,'archived','73f11a79-6e05-4162-8561-cf1628fbddc9')
on conflict (branch_code) do update
set branch_name=excluded.branch_name, state_name=excluded.state_name,
    is_state_branch=true, updated_at=now();

create or replace function public.mc_apply_registration_state_branch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_state text; v_branch_id uuid; v_enabled boolean;
begin
  if new.branch_id is not null or new.role not in ('student','parent','teacher') then return new; end if;
  select coalesce(s.branch_mode_enabled,false) into v_enabled
  from public.mc_app_settings s where s.id=true;
  if not coalesce(v_enabled,false) then return new; end if;
  select up.state into v_state from public.user_profiles up where up.user_id=new.user_id;
  if nullif(btrim(v_state),'') is null then
    select ca.state into v_state
    from public.mc_clinic_accounts ca
    join public.mc_clinic_auth_identities ci on ci.clinic_id=ca.clinic_id
    where ci.user_id=new.user_id order by ca.created_at desc limit 1;
  end if;
  select b.id into v_branch_id from public.mc_branches b
  where b.is_state_branch=true and b.status='active'
    and lower(b.state_name)=lower(btrim(coalesce(v_state,''))) limit 1;
  if v_branch_id is not null then new.branch_id := v_branch_id; end if;
  return new;
end;
$$;

drop trigger if exists trg_mc_apply_registration_state_branch on public.user_roles;
create trigger trg_mc_apply_registration_state_branch
before insert on public.user_roles
for each row execute function public.mc_apply_registration_state_branch();

create or replace function public.mc_director_set_branch_mode(p_enabled boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id=v_actor and ur.role='director' and ur.branch_id is null
  ) then raise exception 'Global Director permission required' using errcode='42501'; end if;
  update public.mc_app_settings set branch_mode_enabled=coalesce(p_enabled,false),
    updated_by=v_actor, updated_at=now() where id=true;
  insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details)
  values(v_actor,'branch_mode_updated','settings','national-branch-mode',
    jsonb_build_object('branch_mode_enabled',coalesce(p_enabled,false)));
  return jsonb_build_object('branch_mode_enabled',coalesce(p_enabled,false));
end;
$$;
revoke all on function public.mc_director_set_branch_mode(boolean) from public, anon;
grant execute on function public.mc_director_set_branch_mode(boolean) to authenticated;

create or replace function public.mc_director_get_state_population()
returns table(state_name text, registered_students bigint, registered_parents bigint,
 registered_teachers bigint, branch_id uuid, branch_status text)
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles ur
    where ur.user_id=auth.uid() and ur.role='director' and ur.branch_id is null
  ) then raise exception 'Global Director permission required' using errcode='42501'; end if;
  return query
  with state_counts as (
    select lower(btrim(up.state)) as state_key,
      count(distinct ur.user_id) filter (where ur.role='student')::bigint as students,
      count(distinct ur.user_id) filter (where ur.role='parent')::bigint as parents,
      count(distinct ur.user_id) filter (where ur.role='teacher')::bigint as teachers
    from public.user_profiles up left join public.user_roles ur on ur.user_id=up.user_id
    where nullif(btrim(up.state),'') is not null group by lower(btrim(up.state))
  )
  select coalesce(b.state_name,initcap(sc.state_key))::text,
    coalesce(sc.students,0),coalesce(sc.parents,0),coalesce(sc.teachers,0),b.id,b.status
  from state_counts sc full join public.mc_branches b
    on b.is_state_branch=true and lower(b.state_name)=sc.state_key
  order by coalesce(b.state_name,initcap(sc.state_key));
end;
$$;
revoke all on function public.mc_director_get_state_population() from public, anon;
grant execute on function public.mc_director_get_state_population() to authenticated;
