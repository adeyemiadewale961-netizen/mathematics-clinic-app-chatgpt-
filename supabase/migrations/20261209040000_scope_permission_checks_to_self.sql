-- Prevent authenticated callers from probing another user's permission state.
create or replace function public.mc_has_department_permission(p_user_id uuid,p_permission_key text)
returns boolean language sql stable security definer set search_path=''
as $$
 select case when auth.uid() is not null and auth.uid()<>p_user_id then false else exists(
   select 1 from public.mc_admin_permission_grants g
   join public.mc_admin_permission_catalog c on c.permission_key=g.permission_key and c.active
   join public.mc_admin_departments d on d.department_key=c.department_key and d.active
   where g.user_id=p_user_id and g.permission_key=p_permission_key and g.revoked_at is null
 ) end;
$$;
revoke all on function public.mc_has_department_permission(uuid,text) from public,anon;
grant execute on function public.mc_has_department_permission(uuid,text) to authenticated,service_role;
