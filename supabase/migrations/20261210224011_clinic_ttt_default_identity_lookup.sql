create or replace function public.mc_ttt_ensure_defaults()
returns integer language plpgsql security definer set search_path=''
as $$
declare v_role text; v_activity text; v_count integer;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 select a.account_role into v_role from public.mc_clinic_auth_identities i
 join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
 where i.user_id=auth.uid() and a.account_status='active' limit 1;
 if v_role is null then raise exception 'Active Clinic account required' using errcode='42501'; end if;
 v_activity:=case when v_role='parent' then 'Work' else 'School' end;
 insert into public.mc_ttt_slots(user_id,day_of_week,hour_of_day,activity,color,timezone,created_at,updated_at)
 select auth.uid(),d,h,v_activity,'#64748b','Africa/Lagos',now(),now()
 from generate_series(1,5) d cross join generate_series(7,14) h
 on conflict(user_id,day_of_week,hour_of_day) do nothing;
 get diagnostics v_count=row_count; return v_count;
end; $$;
revoke all on function public.mc_ttt_ensure_defaults() from public,anon;
grant execute on function public.mc_ttt_ensure_defaults() to authenticated;
