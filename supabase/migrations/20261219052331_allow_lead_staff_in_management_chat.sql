-- Expand the authorised management role set to include Lead Admin and the lead role.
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
