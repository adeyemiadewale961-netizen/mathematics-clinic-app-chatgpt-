create or replace function public.mc_staff_chat_contacts()
returns table(user_id uuid,full_name text,role text) language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or not exists(select 1 from public.user_roles ur where ur.user_id=v_user and lower(ur.role) in ('director','manager','admin','lead','lead_admin')) then raise exception 'Staff chat is restricted to authorised management accounts'; end if;
 return query select ur.user_id,coalesce(a.full_name,'Staff member'),lower(ur.role)
 from public.user_roles ur left join public.mc_clinic_identity_links l on l.user_id=ur.user_id left join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
 where lower(ur.role) in ('director','manager','admin','lead','lead_admin') and ur.user_id<>v_user
 group by ur.user_id,a.full_name,ur.role order by coalesce(a.full_name,'Staff member');
end $$;
grant execute on function public.mc_staff_chat_contacts() to authenticated;
