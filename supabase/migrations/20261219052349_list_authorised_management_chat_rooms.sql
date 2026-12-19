create or replace function public.mc_list_managers_association_rooms()
returns table(room_id text,room_title text) language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_role text;
begin
 if v_user is null then raise exception 'Sign in first'; end if;
 select lower(role) into v_role from public.user_roles where user_id=v_user and lower(role) in ('director','manager','admin','lead','lead_admin')
 order by case lower(role) when 'director' then 1 when 'manager' then 2 when 'lead_admin' then 3 when 'lead' then 4 else 5 end limit 1;
 if v_role is null then raise exception 'Managers Association is restricted'; end if;
 if v_role in ('director','manager','lead_admin') or exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and g.permission_key in ('people_accounts.view','people_accounts.manage_permissions','communications.manage_notices')) then
  return query select 'managers'::text,'Managers Association — General Room'::text;
 end if;
 return query select 'managers:'||d.department_key,d.display_name from public.mc_admin_departments d
 where d.active and (v_role='director' or exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and (g.permission_key like d.department_key||'.%' or g.permission_key='people_accounts.manage_permissions')))
 order by d.sort_order,d.display_name;
end $$;
grant execute on function public.mc_list_managers_association_rooms() to authenticated;
