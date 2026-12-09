-- Seed actionable department permissions and add Director-controlled grant/revoke RPCs.
insert into public.mc_admin_permission_catalog(permission_key,department_key,display_name,description,sensitive)
values
('people_accounts.view','people_accounts','View staff and account directory','Read staff/account directory.',false),
('people_accounts.assign_roles','people_accounts','Assign staff roles','Assign or revoke staff role assignments.',true),
('people_accounts.manage_permissions','people_accounts','Manage department permissions','Grant and revoke department permissions.',true),
('learning_content.manage_lessons','learning_content','Manage lessons','Create, edit, publish, and organize lessons.',false),
('learning_content.review_questions','learning_content','Review question bank','Review, correct, and approve submitted questions.',false),
('competitions.manage','competitions','Manage competitions','Configure and administer competitions.',true),
('communications.manage_notices','communications','Manage notices','Create and manage notices and broadcasts.',false),
('finance.manage_coin_controls','finance','Manage coin controls','Change coin charging and reward controls.',true),
('finance.gift_coins','finance','Gift coins','Issue bonus coin gifts.',true),
('advert_media.review','advert_media','Review advert media','Preview and approve/reject submitted media.',false),
('advert_media.publish','advert_media','Publish adverts','Publish approved advert campaigns.',true),
('operations_security.view_audit','operations_security','View audit history','Read administrative audit history.',false),
('operations_security.manage_security','operations_security','Manage security controls','Change security and service controls.',true)
on conflict(permission_key) do update set department_key=excluded.department_key,display_name=excluded.display_name,description=excluded.description,sensitive=excluded.sensitive;

create or replace function public.mc_director_set_admin_permission(
 p_actor_user_id uuid,p_target_user_id uuid,p_permission_key text,p_granted boolean,p_note text default null
) returns public.mc_admin_permission_grants
language plpgsql security definer set search_path=''
as $$
declare result_row public.mc_admin_permission_grants;
begin
 if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then
   raise exception using errcode='42501',message='Global Director permission required.';
 end if;
 if p_actor_user_id=p_target_user_id then
   raise exception using errcode='22023',message='Director permission changes must target another account.';
 end if;
 if not exists(select 1 from auth.users where id=p_target_user_id) then
   raise exception using errcode='P0002',message='Target account not found.';
 end if;
 if not exists(select 1 from public.mc_admin_permission_catalog where permission_key=p_permission_key and active) then
   raise exception using errcode='22023',message='Unknown or inactive permission.';
 end if;
 if p_granted then
   insert into public.mc_admin_permission_grants(user_id,permission_key,granted_by,grant_note)
   values(p_target_user_id,p_permission_key,p_actor_user_id,nullif(left(coalesce(p_note,''),500),''))
   on conflict(user_id,permission_key) where revoked_at is null do update
      set grant_note=excluded.grant_note
   returning * into result_row;
 else
   update public.mc_admin_permission_grants
      set revoked_by=p_actor_user_id,revoked_at=now(),
          grant_note=coalesce(nullif(left(coalesce(p_note,''),500),''),grant_note)
    where user_id=p_target_user_id and permission_key=p_permission_key and revoked_at is null
    returning * into result_row;
   if not found then raise exception using errcode='P0002',message='Active permission grant not found.'; end if;
 end if;
 return result_row;
end $$;
revoke all on function public.mc_director_set_admin_permission(uuid,uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.mc_director_set_admin_permission(uuid,uuid,text,boolean,text) to service_role;
