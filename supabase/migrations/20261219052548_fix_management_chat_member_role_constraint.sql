create or replace function public.mc_open_managers_association(p_department_key text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_role text; v_conversation uuid; v_assoc text;
begin
 if v_user is null then raise exception 'Sign in to open Managers Association'; end if;
 select lower(ur.role) into v_role from public.user_roles ur where ur.user_id=v_user and (ur.branch_id is null or lower(ur.role) in ('admin','lead','lead_admin','director','manager'))
 order by case lower(ur.role) when 'director' then 1 when 'manager' then 2 when 'lead_admin' then 3 when 'lead' then 4 else 5 end limit 1;
 if v_role is null or v_role not in ('director','manager','admin','lead','lead_admin') then raise exception 'Managers Association is restricted to authorised management accounts'; end if;
 if p_department_key is null or btrim(p_department_key)='' then v_assoc:='managers-general';
 else
  if not exists(select 1 from public.mc_admin_departments d where d.department_key=p_department_key and d.active) then raise exception 'Unknown or inactive department'; end if;
  if v_role<>'director' and not exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and (g.permission_key like p_department_key||'.%' or g.permission_key='people_accounts.manage_permissions')) then raise exception 'You have not been granted access to this department room'; end if;
  v_assoc:='managers-dept:'||p_department_key;
 end if;
 if v_assoc='managers-general' and v_role not in ('director','manager','lead_admin') and not exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and g.permission_key in ('people_accounts.view','people_accounts.manage_permissions','communications.manage_notices')) then raise exception 'The Director has not granted Managers Association access to this account'; end if;
 insert into public.mc_conversations(conversation_type,title,created_by,association_id)
 values('group',case when p_department_key is null then 'Managers Association — General Room' else (select display_name from public.mc_admin_departments where department_key=p_department_key) end,v_user,v_assoc)
 on conflict(association_id) where association_id is not null do nothing;
 select id into v_conversation from public.mc_conversations where association_id=v_assoc;
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) values(v_conversation,v_user,'member') on conflict(conversation_id,user_id) do nothing;
 return v_conversation;
end $$;

create or replace function public.mc_start_staff_direct_conversation(p_other_user_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_key text; v_conversation uuid;
begin
 if v_user is null or p_other_user_id is null or p_other_user_id=v_user then raise exception 'Choose another staff account'; end if;
 if not exists(select 1 from public.user_roles where user_id=v_user and lower(role) in ('director','manager','admin','lead','lead_admin')) or not exists(select 1 from public.user_roles where user_id=p_other_user_id and lower(role) in ('director','manager','admin','lead','lead_admin')) then raise exception 'Both accounts must be authorised management accounts'; end if;
 v_key:=least(v_user::text,p_other_user_id::text)||':'||greatest(v_user::text,p_other_user_id::text);
 insert into public.mc_conversations(conversation_type,title,created_by,direct_key) values('direct','Management direct chat',v_user,v_key) on conflict(direct_key) where direct_key is not null do nothing;
 select id into v_conversation from public.mc_conversations where direct_key=v_key;
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) select v_conversation,u,'member' from unnest(array[v_user,p_other_user_id]) u on conflict(conversation_id,user_id) do nothing;
 return v_conversation;
end $$;
