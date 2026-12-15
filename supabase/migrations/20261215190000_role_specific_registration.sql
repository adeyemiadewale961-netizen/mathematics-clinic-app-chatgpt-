-- Role-specific registration: only students require an academic level.
-- Parent-only family details are persisted on mc_clinic_accounts.
alter table public.mc_clinic_accounts add column if not exists marital_status text;
alter table public.mc_clinic_accounts add column if not exists number_of_children smallint;
do $$ begin
 if not exists(select 1 from pg_constraint where conname='mc_clinic_accounts_marital_status_check') then
  alter table public.mc_clinic_accounts add constraint mc_clinic_accounts_marital_status_check check(marital_status is null or marital_status in ('Married','Divorced'));
 end if;
 if not exists(select 1 from pg_constraint where conname='mc_clinic_accounts_number_of_children_check') then
  alter table public.mc_clinic_accounts add constraint mc_clinic_accounts_number_of_children_check check(number_of_children is null or number_of_children between 0 and 30);
 end if;
end $$;

create or replace function public.mc_register_phone_pin_account(
 p_user_id uuid,p_role text,p_full_name text,p_phone text,p_email text,p_gender text,p_salutation text,
 p_age smallint,p_birth_year smallint,p_birth_day smallint,p_birth_month smallint,p_academic_level smallint,
 p_state text,p_country text,p_pin_hash text
) returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_prefix text;v_next bigint;v_clinic_id text;v_phone text;v_email text;v_birth_date date;v_expected_age integer;
begin
 v_phone:=nullif(regexp_replace(coalesce(p_phone,''),'[^0-9+]','','g'),'');
 v_email:=nullif(lower(btrim(coalesce(p_email,''))),'');
 if p_birth_year between 1900 and extract(year from current_date)::integer and p_birth_month between 1 and 12 and p_birth_day between 1 and 31 then
  begin v_birth_date:=make_date(p_birth_year,p_birth_month,p_birth_day); exception when others then v_birth_date:=null; end;
 end if;
 if v_birth_date is not null then v_expected_age:=extract(year from age(current_date,v_birth_date))::integer; end if;
 if p_user_id is null or p_role not in ('student','teacher','parent')
 or length(btrim(coalesce(p_full_name,''))) not between 1 and 160
 or (length(regexp_replace(coalesce(v_phone,''),'[^0-9]','','g'))<8 and v_email is null)
 or (v_phone is not null and length(regexp_replace(v_phone,'[^0-9]','','g'))>15)
 or (v_email is not null and v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$')
 or p_gender not in ('Male','Female') or p_age not between 5 and 99
 or v_birth_date is null or p_age<>v_expected_age
 or (p_role='student' and p_academic_level not in (1,2,3))
 or (p_role in ('teacher','parent') and p_academic_level is not null)
 or length(btrim(coalesce(p_country,''))) not between 2 and 100 or length(coalesce(p_pin_hash,''))<30 then
  raise exception 'Registration details are invalid' using errcode='22023';
 end if;
 if p_role in ('teacher','parent') and coalesce(p_salutation,'') not in ('Mr','Miss','Mrs') then raise exception 'A title is required for this account type' using errcode='22023'; end if;
 if p_role='student' and nullif(p_salutation,'') is not null then raise exception 'Student accounts do not use a title' using errcode='22023'; end if;
 v_prefix:=case p_role when 'teacher' then 'MCT' when 'parent' then 'MCP' else 'MCS' end;
 perform pg_advisory_xact_lock(hashtextextended('clinic-id:'||v_prefix,0));
 select coalesce(max(substring(clinic_id from 4)::bigint),0)+1 into v_next from public.mc_clinic_accounts where clinic_id like v_prefix||'%';
 v_clinic_id:=v_prefix||lpad(v_next::text,2,'0');
 insert into public.mc_clinic_accounts(clinic_id,account_role,full_name,email,phone,gender,salutation,age,birth_year,birth_day,birth_month,academic_level,state,country,account_status,pin_hash,pin_hash_scheme,pin_hash_updated_at)
 values(v_clinic_id,p_role,btrim(p_full_name),v_email,v_phone,p_gender,nullif(p_salutation,''),p_age,p_birth_year,p_birth_day,p_birth_month,p_academic_level,nullif(btrim(coalesce(p_state,'')),''),btrim(p_country),'active',p_pin_hash,'bcrypt',now());
 insert into public.user_profiles(user_id,display_name,phone,state,country,birth_year,birth_day,birth_month,gender,academic_level)
 values(p_user_id,btrim(p_full_name),v_phone,nullif(btrim(coalesce(p_state,'')),''),btrim(p_country),p_birth_year,p_birth_day,p_birth_month,p_gender,p_academic_level)
 on conflict(user_id) do update set display_name=excluded.display_name,phone=excluded.phone,state=excluded.state,country=excluded.country,birth_year=excluded.birth_year,birth_day=excluded.birth_day,birth_month=excluded.birth_month,gender=excluded.gender,academic_level=excluded.academic_level;
 insert into public.user_roles(user_id,role,branch_id,assigned_by) values(p_user_id,p_role,null,null);
 insert into public.mc_clinic_auth_identities(clinic_id,user_id,identity_kind) values(v_clinic_id,p_user_id,'phone_pin');
 insert into public.mc_clinic_pin_security_audit(clinic_id,actor_user_id,action) values(v_clinic_id,p_user_id,'phone_account_registered');
 return jsonb_build_object('ok',true,'clinic_id',v_clinic_id);
end;$function$;

create or replace function public.mc_register_phone_pin_account_with_track(
 p_user_id uuid,p_role text,p_full_name text,p_phone text,p_email text,p_gender text,p_salutation text,
 p_age smallint,p_birth_year smallint,p_birth_day smallint,p_birth_month smallint,p_academic_level smallint,
 p_academic_track text,p_state text,p_country text,p_pin_hash text
) returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare v_result jsonb;v_track text;v_clinic_id text;
begin
 if p_role='student' then
  if p_academic_level not in (1,2,3) then raise exception 'Students must choose an academic level' using errcode='22023'; end if;
  if p_academic_level=3 then
   if p_academic_track not in ('Science','Commercial','Arts') then raise exception 'Level 3 students must choose Science, Commercial or Arts' using errcode='22023'; end if;
   v_track:=p_academic_track;
  else
   if p_academic_track is not null then raise exception 'Academic track is only valid for Level 3 student accounts' using errcode='22023'; end if;
   v_track:=null;
  end if;
 else
  if p_academic_level is not null or p_academic_track is not null then raise exception 'Parents and teachers do not have academic levels or tracks' using errcode='22023'; end if;
  v_track:=null;
 end if;
 v_result:=public.mc_register_phone_pin_account(p_user_id,p_role,p_full_name,p_phone,p_email,p_gender,p_salutation,p_age,p_birth_year,p_birth_day,p_birth_month,p_academic_level,p_state,p_country,p_pin_hash);
 v_clinic_id:=v_result->>'clinic_id';
 update public.mc_clinic_accounts set academic_track=v_track where clinic_id=v_clinic_id;
 update public.user_profiles set academic_track=v_track where user_id=p_user_id;
 return v_result;
end;$function$;
