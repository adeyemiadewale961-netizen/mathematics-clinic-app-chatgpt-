-- Align TTT parent-child lookups with the phone-PIN identity used by
-- mc_parent_child_links. This avoids mixing alternate login identities.
create or replace function public.mc_ttt_list_children()
returns table(child_user_id uuid,clinic_id text,full_name text,academic_level smallint)
language plpgsql stable security definer set search_path=''
as $$
declare v_parent_clinic_id text;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id into v_parent_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
 where i.user_id=auth.uid() and i.identity_kind='phone_pin' and a.account_role='parent' and a.account_status='active' limit 1;
 if v_parent_clinic_id is null then raise exception 'Parent account required' using errcode='42501'; end if;
 return query select ci.user_id,c.clinic_id,c.full_name,c.academic_level from public.mc_parent_child_links l
 join public.mc_clinic_accounts c on c.clinic_id=l.child_clinic_id and c.account_status='active'
 join public.mc_clinic_auth_identities ci on ci.clinic_id=c.clinic_id and ci.identity_kind='phone_pin'
 where l.parent_clinic_id=v_parent_clinic_id order by c.full_name;
end; $$;

create or replace function public.mc_ttt_get_child_slots(p_child_user_id uuid)
returns setof public.mc_ttt_slots language plpgsql stable security definer set search_path=''
as $$
declare v_parent_clinic_id text; v_child_clinic_id text;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id into v_parent_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
 where i.user_id=auth.uid() and i.identity_kind='phone_pin' and a.account_role='parent' and a.account_status='active' limit 1;
 select c.clinic_id into v_child_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts c on c.clinic_id=i.clinic_id
 where i.user_id=p_child_user_id and i.identity_kind='phone_pin' and c.account_role='student' and c.account_status='active' limit 1;
 if v_parent_clinic_id is null or v_child_clinic_id is null or not exists(select 1 from public.mc_parent_child_links l where l.parent_clinic_id=v_parent_clinic_id and l.child_clinic_id=v_child_clinic_id) then raise exception 'This child is not linked to your parent account' using errcode='42501'; end if;
 return query select s.* from public.mc_ttt_slots s where s.user_id=p_child_user_id order by s.day_of_week,s.hour_of_day;
end; $$;

create or replace function public.mc_ttt_upsert_child_slot(p_child_user_id uuid,p_day smallint,p_hour smallint,p_activity text,p_subject text,p_color text,p_notes text,p_enabled boolean default true,p_timezone text default 'Africa/Lagos')
returns public.mc_ttt_slots language plpgsql security definer set search_path=''
as $$
declare v_parent_clinic_id text; v_child_clinic_id text; v_row public.mc_ttt_slots;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id into v_parent_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where i.user_id=auth.uid() and i.identity_kind='phone_pin' and a.account_role='parent' and a.account_status='active' limit 1;
 select c.clinic_id into v_child_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts c on c.clinic_id=i.clinic_id where i.user_id=p_child_user_id and i.identity_kind='phone_pin' and c.account_role='student' and c.account_status='active' limit 1;
 if v_parent_clinic_id is null or v_child_clinic_id is null or not exists(select 1 from public.mc_parent_child_links l where l.parent_clinic_id=v_parent_clinic_id and l.child_clinic_id=v_child_clinic_id) then raise exception 'This child is not linked to your parent account' using errcode='42501'; end if;
 insert into public.mc_ttt_slots(user_id,day_of_week,hour_of_day,activity,subject,color,notes,enabled,timezone,updated_at)
 values(p_child_user_id,p_day,p_hour,btrim(p_activity),nullif(btrim(coalesce(p_subject,'')),''),p_color,coalesce(p_notes,''),p_enabled,coalesce(nullif(p_timezone,''),'Africa/Lagos'),now())
 on conflict(user_id,day_of_week,hour_of_day) do update set activity=excluded.activity,subject=excluded.subject,color=excluded.color,notes=excluded.notes,enabled=excluded.enabled,timezone=excluded.timezone,completed_at=null,updated_at=now()
 returning * into v_row;
 return v_row;
end; $$;

create or replace function public.mc_ttt_delete_child_slot(p_child_user_id uuid,p_day smallint,p_hour smallint)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_parent_clinic_id text; v_child_clinic_id text;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id into v_parent_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where i.user_id=auth.uid() and i.identity_kind='phone_pin' and a.account_role='parent' and a.account_status='active' limit 1;
 select c.clinic_id into v_child_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts c on c.clinic_id=i.clinic_id where i.user_id=p_child_user_id and i.identity_kind='phone_pin' and c.account_role='student' and c.account_status='active' limit 1;
 if v_parent_clinic_id is null or v_child_clinic_id is null or not exists(select 1 from public.mc_parent_child_links l where l.parent_clinic_id=v_parent_clinic_id and l.child_clinic_id=v_child_clinic_id) then raise exception 'This child is not linked to your parent account' using errcode='42501'; end if;
 delete from public.mc_ttt_slots where user_id=p_child_user_id and day_of_week=p_day and hour_of_day=p_hour; return found;
end; $$;

create or replace function public.mc_ttt_mark_child_done(p_child_user_id uuid,p_day smallint,p_hour smallint,p_done boolean)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_parent_clinic_id text; v_child_clinic_id text;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id into v_parent_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where i.user_id=auth.uid() and i.identity_kind='phone_pin' and a.account_role='parent' and a.account_status='active' limit 1;
 select c.clinic_id into v_child_clinic_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts c on c.clinic_id=i.clinic_id where i.user_id=p_child_user_id and i.identity_kind='phone_pin' and c.account_role='student' and c.account_status='active' limit 1;
 if v_parent_clinic_id is null or v_child_clinic_id is null or not exists(select 1 from public.mc_parent_child_links l where l.parent_clinic_id=v_parent_clinic_id and l.child_clinic_id=v_child_clinic_id) then raise exception 'This child is not linked to your parent account' using errcode='42501'; end if;
 update public.mc_ttt_slots set completed_at=case when p_done then now() else null end,updated_at=now() where user_id=p_child_user_id and day_of_week=p_day and hour_of_day=p_hour; return found;
end; $$;
