-- Preserve an immutable Director audit trail for department permission changes.
create or replace function public.mc_director_set_admin_permission(
 p_actor_user_id uuid,p_target_user_id uuid,p_permission_key text,p_granted boolean,p_note text default null
) returns public.mc_admin_permission_grants
language plpgsql security definer set search_path=''
as $$
declare result_row public.mc_admin_permission_grants; v_action text;
begin
 if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then
   raise exception using errcode='42501',message='Global Director permission required.';
 end if;
 if p_actor_user_id=p_target_user_id then raise exception using errcode='22023',message='Director permission changes must target another account.'; end if;
 if not exists(select 1 from auth.users where id=p_target_user_id) then raise exception using errcode='P0002',message='Target account not found.'; end if;
 if not exists(select 1 from public.mc_admin_permission_catalog where permission_key=p_permission_key and active) then raise exception using errcode='22023',message='Unknown or inactive permission.'; end if;
 if p_granted then
   insert into public.mc_admin_permission_grants(user_id,permission_key,granted_by,grant_note)
   values(p_target_user_id,p_permission_key,p_actor_user_id,nullif(left(coalesce(p_note,''),500),''))
   on conflict(user_id,permission_key) where revoked_at is null do update set grant_note=excluded.grant_note
   returning * into result_row;
   v_action:='department_permission_granted';
 else
   update public.mc_admin_permission_grants set revoked_by=p_actor_user_id,revoked_at=now(),
      grant_note=coalesce(nullif(left(coalesce(p_note,''),500),''),grant_note)
    where user_id=p_target_user_id and permission_key=p_permission_key and revoked_at is null
    returning * into result_row;
   if not found then raise exception using errcode='P0002',message='Active permission grant not found.'; end if;
   v_action:='department_permission_revoked';
 end if;
 insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details)
 values(p_actor_user_id,v_action,'staff',p_target_user_id::text,jsonb_build_object('permission_key',p_permission_key,'grant_id',result_row.id,'note',nullif(left(coalesce(p_note,''),500),'')));
 return result_row;
end $$;
revoke all on function public.mc_director_set_admin_permission(uuid,uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.mc_director_set_admin_permission(uuid,uuid,text,boolean,text) to service_role;
