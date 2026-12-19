create or replace function public.mc_management_role_for_user(p_user_id uuid)
returns text language sql stable security definer set search_path=''
as $$
 select role from (
  select lower(ur.role) as role,0 as priority from public.user_roles ur where ur.user_id=p_user_id and lower(ur.role) in ('director','manager','admin','lead','lead_admin')
  union all
  select lower(a.account_role) as role,1 as priority from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
  where l.user_id=p_user_id and lower(a.account_role) in ('director','manager','admin','lead','lead_admin')
 ) roles order by priority,case role when 'director' then 1 when 'manager' then 2 when 'lead_admin' then 3 when 'lead' then 4 else 5 end limit 1
$$;
revoke all on function public.mc_management_role_for_user(uuid) from public,anon,authenticated;

create or replace function public.mc_staff_chat_contacts()
returns table(user_id uuid,full_name text,role text) language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Staff chat is restricted to authorised management accounts'; end if;
 return query select l.user_id,coalesce(a.full_name,'Staff member'),public.mc_management_role_for_user(l.user_id)
 from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
 where l.user_id<>v_user and public.mc_management_role_for_user(l.user_id) is not null
 group by l.user_id,a.full_name order by coalesce(a.full_name,'Staff member');
end $$;

create or replace function public.mc_start_staff_direct_conversation(p_other_user_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_key text; v_conversation uuid;
begin
 if v_user is null or p_other_user_id is null or p_other_user_id=v_user then raise exception 'Choose another staff account'; end if;
 if public.mc_management_role_for_user(v_user) is null or public.mc_management_role_for_user(p_other_user_id) is null then raise exception 'Both accounts must be authorised management accounts'; end if;
 v_key:=least(v_user::text,p_other_user_id::text)||':'||greatest(v_user::text,p_other_user_id::text);
 insert into public.mc_conversations(conversation_type,title,created_by,direct_key) values('direct','Management direct chat',v_user,v_key) on conflict(direct_key) where direct_key is not null do nothing;
 select id into v_conversation from public.mc_conversations where direct_key=v_key;
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) select v_conversation,u,'member' from unnest(array[v_user,p_other_user_id]) u on conflict(conversation_id,user_id) do nothing;
 return v_conversation;
end $$;

create or replace function public.mc_open_managers_association(p_department_key text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_role text; v_conversation uuid; v_assoc text;
begin
 if v_user is null then raise exception 'Sign in to open Managers Association'; end if;
 v_role:=public.mc_management_role_for_user(v_user);
 if v_role is null then raise exception 'Managers Association is restricted to authorised management accounts'; end if;
 if p_department_key is null or btrim(p_department_key)='' then v_assoc:='managers-general';
 else
  if not exists(select 1 from public.mc_admin_departments d where d.department_key=p_department_key and d.active) then raise exception 'Unknown or inactive department'; end if;
  if v_role<>'director' and not exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and (g.permission_key like p_department_key||'.%' or g.permission_key='people_accounts.manage_permissions')) then raise exception 'You have not been granted access to this department room'; end if;
  v_assoc:='managers-dept:'||p_department_key;
 end if;
 if v_assoc='managers-general' and v_role not in ('director','manager','lead_admin') and not exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and g.permission_key in ('people_accounts.view','people_accounts.manage_permissions','communications.manage_notices')) then raise exception 'The Director has not granted Managers Association access to this account'; end if;
 insert into public.mc_conversations(conversation_type,title,created_by,association_id) values('group',case when p_department_key is null then 'Managers Association — General Room' else (select display_name from public.mc_admin_departments where department_key=p_department_key) end,v_user,v_assoc) on conflict(association_id) where association_id is not null do nothing;
 select id into v_conversation from public.mc_conversations where association_id=v_assoc;
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) values(v_conversation,v_user,'member') on conflict(conversation_id,user_id) do nothing;
 return v_conversation;
end $$;

create or replace function public.mc_list_managers_association_rooms()
returns table(room_id text,room_title text) language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_role text;
begin
 if v_user is null then raise exception 'Sign in first'; end if;
 v_role:=public.mc_management_role_for_user(v_user);
 if v_role is null then raise exception 'Managers Association is restricted'; end if;
 if v_role in ('director','manager','lead_admin') or exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and g.permission_key in ('people_accounts.view','people_accounts.manage_permissions','communications.manage_notices')) then return query select 'managers'::text,'Managers Association — General Room'::text; end if;
 return query select 'managers:'||d.department_key,d.display_name from public.mc_admin_departments d where d.active and (v_role='director' or exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and (g.permission_key like d.department_key||'.%' or g.permission_key='people_accounts.manage_permissions'))) order by d.sort_order,d.display_name;
end $$;
