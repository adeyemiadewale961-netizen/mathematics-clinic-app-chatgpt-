create or replace function public.mc_set_care_request_voice(p_request_id uuid,p_voice_path text,p_voice_seconds integer)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 if p_voice_seconds is null or p_voice_seconds<1 or p_voice_seconds>60 or split_part(p_voice_path,'/',1)<>p_request_id::text or split_part(p_voice_path,'/',2)<>auth.uid()::text then raise exception 'Invalid Customer Care voice note'; end if;
 update public.mc_counseling_requests set voice_path=p_voice_path,voice_seconds=p_voice_seconds,updated_at=now() where id=p_request_id and user_id=auth.uid();
 if not found then raise exception 'Customer Care message not found'; end if;
 return true;
end $$;
grant execute on function public.mc_set_care_request_voice(uuid,text,integer) to authenticated;

-- The Director and managers can access the General Room. Lead Admin is included;
-- Admin accounts need a Director-granted management permission. Department rooms
-- require an explicit department permission, except for the Director.
create or replace function public.mc_open_managers_association(p_department_key text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_role text; v_conversation uuid; v_assoc text;
begin
 if v_user is null then raise exception 'Sign in to open Managers Association'; end if;
 select lower(ur.role) into v_role from public.user_roles ur
 where ur.user_id=v_user and (ur.branch_id is null or lower(ur.role) in ('admin','lead','lead_admin','director','manager'))
 order by case lower(ur.role) when 'director' then 1 when 'manager' then 2 when 'lead_admin' then 3 when 'lead' then 4 else 5 end limit 1;
 if v_role is null or v_role not in ('director','manager','admin','lead','lead_admin') then raise exception 'Managers Association is restricted to authorised management accounts'; end if;
 if p_department_key is null or btrim(p_department_key)='' then v_assoc:='managers-general';
 else
  if not exists(select 1 from public.mc_admin_departments d where d.department_key=p_department_key and d.active) then raise exception 'Unknown or inactive department'; end if;
  if v_role<>'director' and not exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and (g.permission_key like p_department_key||'.%' or g.permission_key='people_accounts.manage_permissions')) then raise exception 'You have not been granted access to this department room'; end if;
  v_assoc:='managers-dept:'||p_department_key;
 end if;
 if v_assoc='managers-general' and v_role not in ('director','manager','lead_admin') and not exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and g.permission_key in ('people_accounts.view','people_accounts.manage_permissions','communications.manage_notices')) then raise exception 'The Director has not granted Managers Association access to this account'; end if;
 insert into public.mc_conversations(conversation_type,title,created_by,association_id) values('group',case when p_department_key is null then 'Managers Association — General Room' else (select display_name from public.mc_admin_departments where department_key=p_department_key) end,v_user,v_assoc)
 on conflict(association_id) where association_id is not null do nothing;
 select id into v_conversation from public.mc_conversations where association_id=v_assoc;
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) values(v_conversation,v_user,v_role) on conflict(conversation_id,user_id) do nothing;
 return v_conversation;
end $$;
grant execute on function public.mc_open_managers_association(text) to authenticated;
