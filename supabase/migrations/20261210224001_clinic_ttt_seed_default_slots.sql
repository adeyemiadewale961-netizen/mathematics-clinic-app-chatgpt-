create or replace function public.mc_ttt_ensure_defaults()
returns integer language plpgsql security definer set search_path=''
as $$
declare v_role text; v_activity text; v_count integer;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.account_role into v_role from public.mc_clinic_auth_identities i
 join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
 where i.user_id=auth.uid() and i.identity_kind='phone_pin' and a.account_status='active' limit 1;
 if v_role is null then raise exception 'Active Clinic account required' using errcode='42501'; end if;
 v_activity:=case when v_role='parent' then 'Work' else 'School' end;
 insert into public.mc_ttt_slots(user_id,day_of_week,hour_of_day,activity,color,timezone,created_at,updated_at)
 select auth.uid(),d,h,v_activity,'#64748b','Africa/Lagos',now(),now()
 from generate_series(1,5) d cross join generate_series(7,14) h
 on conflict(user_id,day_of_week,hour_of_day) do nothing;
 get diagnostics v_count=row_count; return v_count;
end; $$;

create or replace function public.mc_ttt_ensure_child_defaults(p_child_user_id uuid)
returns integer language plpgsql security definer set search_path=''
as $$
declare v_parent_clinic_id text; v_child_clinic_id text; v_count integer;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.clinic_id into v_parent_clinic_id from public.mc_clinic_auth_identities i
 join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
 where i.user_id=auth.uid() and i.identity_kind='phone_pin' and a.account_role='parent' and a.account_status='active' limit 1;
 select c.clinic_id into v_child_clinic_id from public.mc_clinic_auth_identities i
 join public.mc_clinic_accounts c on c.clinic_id=i.clinic_id
 where i.user_id=p_child_user_id and i.identity_kind='phone_pin' and c.account_role='student' and c.account_status='active' limit 1;
 if v_parent_clinic_id is null or v_child_clinic_id is null or not exists(
   select 1 from public.mc_parent_child_links l where l.parent_clinic_id=v_parent_clinic_id and l.child_clinic_id=v_child_clinic_id
 ) then raise exception 'This child is not linked to your parent account' using errcode='42501'; end if;
 insert into public.mc_ttt_slots(user_id,day_of_week,hour_of_day,activity,color,timezone,created_at,updated_at)
 select p_child_user_id,d,h,'School','#64748b','Africa/Lagos',now(),now()
 from generate_series(1,5) d cross join generate_series(7,14) h
 on conflict(user_id,day_of_week,hour_of_day) do nothing;
 get diagnostics v_count=row_count; return v_count;
end; $$;
revoke all on function public.mc_ttt_ensure_defaults() from public,anon;
revoke all on function public.mc_ttt_ensure_child_defaults(uuid) from public,anon;
grant execute on function public.mc_ttt_ensure_defaults() to authenticated;
grant execute on function public.mc_ttt_ensure_child_defaults(uuid) to authenticated;
