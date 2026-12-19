alter table public.mc_conversations add column if not exists direct_key text;
create unique index if not exists mc_conversations_direct_key_uidx on public.mc_conversations(direct_key) where direct_key is not null;
alter table public.mc_counseling_requests add column if not exists voice_path text, add column if not exists voice_seconds smallint, add column if not exists staff_voice_path text, add column if not exists staff_voice_seconds smallint;

create or replace function public.mc_open_managers_association(p_department_key text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_role text; v_conversation uuid; v_assoc text;
begin
 if v_user is null then raise exception 'Sign in to open Managers Association'; end if;
 select lower(role) into v_role from public.user_roles where user_id=v_user and lower(role) in ('director','manager','admin','lead','lead_admin') limit 1;
 if v_role is null then raise exception 'Managers Association is restricted to authorised management accounts'; end if;
 if p_department_key is null or btrim(p_department_key)='' then v_assoc:='managers-general';
 else
  if not exists(select 1 from public.mc_admin_departments where department_key=p_department_key and active) then raise exception 'Unknown or inactive department'; end if;
  if v_role<>'director' and not exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and (g.permission_key like p_department_key||'.%' or g.permission_key='people_accounts.manage_permissions')) then raise exception 'Department room access has not been granted'; end if;
  v_assoc:='managers-dept:'||p_department_key;
 end if;
 if v_assoc='managers-general' and v_role not in ('director','manager','lead_admin') and not exists(select 1 from public.mc_admin_permission_grants g where g.user_id=v_user and g.revoked_at is null and g.permission_key in ('people_accounts.view','people_accounts.manage_permissions','communications.manage_notices')) then raise exception 'The Director has not granted Managers Association access'; end if;
 insert into public.mc_conversations(conversation_type,title,created_by,association_id)
 values('group',case when p_department_key is null then 'Managers Association — General Room' else (select display_name from public.mc_admin_departments where department_key=p_department_key) end,v_user,v_assoc)
 on conflict(association_id) where association_id is not null do nothing;
 select id into v_conversation from public.mc_conversations where association_id=v_assoc;
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) values(v_conversation,v_user,v_role) on conflict(conversation_id,user_id) do nothing;
 return v_conversation;
end $$;

create or replace function public.mc_staff_chat_contacts()
returns table(user_id uuid,full_name text,role text) language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or not exists(select 1 from public.user_roles where user_id=v_user and lower(role) in ('director','manager','admin','lead','lead_admin')) then raise exception 'Staff chat is restricted to authorised management accounts'; end if;
 return query select distinct ur.user_id,coalesce(a.full_name,'Staff member'),lower(ur.role)
 from public.user_roles ur left join public.mc_clinic_identity_links l on l.user_id=ur.user_id left join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
 where lower(ur.role) in ('director','manager','admin','lead','lead_admin') and ur.user_id<>v_user order by 2;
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
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) select v_conversation,u,case when u=v_user then 'sender' else 'recipient' end from unnest(array[v_user,p_other_user_id]) u on conflict(conversation_id,user_id) do nothing;
 return v_conversation;
end $$;

create or replace function public.mc_list_staff_chat_messages(p_conversation_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.mc_conversation_members where conversation_id=p_conversation_id and user_id=auth.uid()) then raise exception 'You are not a member of this staff conversation'; end if;
 if not exists(select 1 from public.mc_conversations c where c.id=p_conversation_id and (c.direct_key is not null or c.association_id like 'managers-%')) then raise exception 'This is not a management conversation'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'sender_user_id',m.sender_user_id,'sender_name',coalesce(a.full_name,'Staff member'),'body',m.body,'voice_path',m.voice_path,'voice_seconds',m.voice_seconds,'created_at',m.created_at) order by m.created_at) from public.mc_messages m left join public.mc_clinic_identity_links l on l.user_id=m.sender_user_id left join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where m.room_id=p_conversation_id::text and m.archived_at is null),'[]'::jsonb);
end $$;

create or replace function public.mc_send_staff_chat_message(p_conversation_id uuid,p_body text default '',p_voice_path text default null,p_voice_seconds integer default null,p_idempotency_key text default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_key text; v_message public.mc_messages%rowtype;
begin
 if v_user is null or not exists(select 1 from public.mc_conversation_members where conversation_id=p_conversation_id and user_id=v_user) then raise exception 'You are not a member of this staff conversation'; end if;
 if not exists(select 1 from public.mc_conversations c where c.id=p_conversation_id and (c.direct_key is not null or c.association_id like 'managers-%')) then raise exception 'Invalid management conversation'; end if;
 if length(trim(coalesce(p_body,'')))=0 and p_voice_path is null then raise exception 'Write a message or record a voice note'; end if;
 if p_voice_path is not null and (p_voice_seconds is null or p_voice_seconds<1 or p_voice_seconds>60 or split_part(p_voice_path,'/',1)<>p_conversation_id::text or split_part(p_voice_path,'/',2)<>v_user::text) then raise exception 'Invalid voice note'; end if;
 v_key:=coalesce(nullif(trim(p_idempotency_key),''),'staff-chat:'||gen_random_uuid()::text);
 select * into v_message from public.mc_messages where sender_user_id=v_user and idempotency_key=v_key;
 if found then return jsonb_build_object('id',v_message.id,'duplicate',true); end if;
 insert into public.mc_messages(room_id,sender_user_id,body,voice_path,voice_seconds,voice_coins,idempotency_key) values(p_conversation_id::text,v_user,coalesce(p_body,''),p_voice_path,p_voice_seconds,0,v_key) returning * into v_message;
 return jsonb_build_object('id',v_message.id,'duplicate',false);
end $$;

drop policy if exists "conversation members read messages" on public.mc_messages;
create policy "conversation members read messages" on public.mc_messages for select to authenticated using (sender_user_id=(select auth.uid()) or exists(select 1 from public.mc_conversation_members m where m.conversation_id::text=mc_messages.room_id and m.user_id=(select auth.uid())));

drop policy if exists "Care participants read voice notes" on storage.objects;
create policy "Care participants read voice notes" on storage.objects for select to authenticated using (bucket_id='mc-chat-voice' and exists(select 1 from public.mc_counseling_requests r where r.id::text=(storage.foldername(name))[1] and (r.user_id=(select auth.uid()) or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])) and (r.voice_path=name or r.staff_voice_path=name)));
drop policy if exists "Care participants upload voice notes" on storage.objects;
create policy "Care participants upload voice notes" on storage.objects for insert to authenticated with check (bucket_id='mc-chat-voice' and (storage.foldername(name))[2]=(select auth.uid())::text and exists(select 1 from public.mc_counseling_requests r where r.id::text=(storage.foldername(name))[1] and (r.user_id=(select auth.uid()) or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))));

grant execute on function public.mc_open_managers_association(text) to authenticated;
grant execute on function public.mc_staff_chat_contacts() to authenticated;
grant execute on function public.mc_start_staff_direct_conversation(uuid) to authenticated;
grant execute on function public.mc_list_staff_chat_messages(uuid) to authenticated;
grant execute on function public.mc_send_staff_chat_message(uuid,text,text,integer,text) to authenticated;
