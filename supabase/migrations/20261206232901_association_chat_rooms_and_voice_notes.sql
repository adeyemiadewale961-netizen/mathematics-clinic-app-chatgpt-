
alter table public.mc_conversations add column if not exists association_id text;
create unique index if not exists mc_conversations_association_id_uidx on public.mc_conversations(association_id) where association_id is not null;
alter table public.mc_messages add column if not exists voice_seconds smallint;
alter table public.mc_messages add column if not exists voice_coins integer not null default 0;
alter table public.mc_messages add column if not exists idempotency_key text;
create unique index if not exists mc_messages_sender_idempotency_uidx on public.mc_messages(sender_user_id,idempotency_key) where idempotency_key is not null;
drop policy if exists "messages visible to sender and staff until room membership is c" on public.mc_messages;
drop policy if exists "members send as themselves" on public.mc_messages;
create policy "conversation members read messages" on public.mc_messages for select to authenticated using (
 sender_user_id=(select auth.uid()) or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])
 or exists(select 1 from public.mc_conversation_members m where m.conversation_id::text=mc_messages.room_id and m.user_id=(select auth.uid()))
);
create policy "conversation members send messages" on public.mc_messages for insert to authenticated with check (
 sender_user_id=(select auth.uid()) and exists(select 1 from public.mc_conversation_members m where m.conversation_id::text=mc_messages.room_id and m.user_id=(select auth.uid()))
);
create or replace function public.mc_open_association_conversation(p_association_id text) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_role text; v_status text; v_title text; v_conversation uuid;
begin
 if v_user is null then raise exception 'Sign in to open this conversation'; end if;
 select a.account_role,a.account_status into v_role,v_status from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=v_user;
 if v_role is null or v_status<>'active' then raise exception 'Your account is not active'; end if;
 if not ((v_role='student' and p_association_id in ('student','student-teacher'))
  or (v_role='teacher' and p_association_id in ('teacher','student-teacher','pta'))
  or (v_role='parent' and p_association_id in ('parent','pta'))
  or (v_role in ('lead','director','lead_admin') and p_association_id in ('student','student-teacher','teacher','pta','parent'))) then
  raise exception 'This association is not available to your account';
 end if;
 v_title:=case p_association_id when 'student' then 'Student Association' when 'student-teacher' then 'Student–Teacher Association'
  when 'teacher' then 'Teacher Association' when 'pta' then 'Parent–Teacher Association' when 'parent' then 'Parent Association' else null end;
 if v_title is null then raise exception 'Unknown association'; end if;
 insert into public.mc_conversations(conversation_type,title,created_by,association_id) values('group',v_title,v_user,p_association_id)
 on conflict(association_id) where association_id is not null do nothing;
 select id into v_conversation from public.mc_conversations where association_id=p_association_id;
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) values(v_conversation,v_user,v_role) on conflict(conversation_id,user_id) do nothing;
 return v_conversation;
end;
$$;
create or replace function public.mc_list_association_messages(p_association_id text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_conversation uuid; v_user uuid:=auth.uid();
begin
 if v_user is null then raise exception 'Sign in to view messages'; end if;
 select public.mc_open_association_conversation(p_association_id) into v_conversation;
 return coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'sender_user_id',m.sender_user_id,'sender_name',coalesce(a.full_name,'Member'),
  'body',m.body,'voice_path',m.voice_path,'voice_seconds',m.voice_seconds,'voice_coins',m.voice_coins,'created_at',m.created_at) order by m.created_at asc)
  from public.mc_messages m left join public.mc_clinic_identity_links l on l.user_id=m.sender_user_id
  left join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where m.room_id=v_conversation::text and m.archived_at is null),'[]'::jsonb);
end;
$$;
create or replace function public.mc_send_association_message(p_association_id text,p_body text default '',p_voice_path text default null,p_voice_seconds integer default null,p_idempotency_key text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_conversation uuid; v_fee integer:=0; v_message public.mc_messages%rowtype; v_wallet jsonb; v_key text;
begin
 if v_user is null then raise exception 'Sign in to send a message'; end if;
 v_conversation:=public.mc_open_association_conversation(p_association_id);
 if length(trim(coalesce(p_body,'')))=0 and p_voice_path is null then raise exception 'Write a message or record a voice note'; end if;
 if p_voice_path is not null then
  if p_voice_seconds is null or p_voice_seconds<1 or p_voice_seconds>60 then raise exception 'Voice notes can be up to one minute'; end if;
  if split_part(p_voice_path,'/',1)<>v_conversation::text or split_part(p_voice_path,'/',2)<>v_user::text then raise exception 'Invalid voice note'; end if;
  v_fee:=10;
 end if;
 v_key:=coalesce(nullif(trim(p_idempotency_key),''),'association-message:'||gen_random_uuid()::text);
 if length(v_key)<8 or length(v_key)>200 then raise exception 'Invalid message reference'; end if;
 select * into v_message from public.mc_messages where sender_user_id=v_user and idempotency_key=v_key;
 if found then return jsonb_build_object('id',v_message.id,'duplicate',true); end if;
 if v_fee>0 then v_wallet:=public.mc_wallet_post_transaction(v_user,-v_fee,'chat_voice_message','chat-voice:'||v_key,v_user,'association_chat',v_conversation::text,jsonb_build_object('voice_seconds',p_voice_seconds,'rate_per_minute',10)); end if;
 insert into public.mc_messages(room_id,sender_user_id,body,voice_path,voice_seconds,voice_coins,idempotency_key)
 values(v_conversation::text,v_user,coalesce(p_body,''),p_voice_path,p_voice_seconds,v_fee,v_key) returning * into v_message;
 return jsonb_build_object('id',v_message.id,'duplicate',false,'voice_coins',v_fee,'wallet_balance',case when v_wallet is null then null else v_wallet->'balance' end);
end;
$$;
revoke all on function public.mc_open_association_conversation(text) from public,anon;
revoke all on function public.mc_list_association_messages(text) from public,anon;
revoke all on function public.mc_send_association_message(text,text,text,integer,text) from public,anon;
grant execute on function public.mc_open_association_conversation(text) to authenticated;
grant execute on function public.mc_list_association_messages(text) to authenticated;
grant execute on function public.mc_send_association_message(text,text,text,integer,text) to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('mc-chat-voice','mc-chat-voice',false,1500000,array['audio/webm','audio/ogg','audio/mp4','audio/mpeg'])
on conflict(id) do update set public=false,file_size_limit=1500000,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "Association members upload their own voice notes" on storage.objects;
create policy "Association members upload their own voice notes" on storage.objects for insert to authenticated with check (
 bucket_id='mc-chat-voice' and (storage.foldername(name))[2]=(select auth.uid())::text
 and exists(select 1 from public.mc_conversation_members m where m.conversation_id::text=(storage.foldername(name))[1] and m.user_id=(select auth.uid()))
);
drop policy if exists "Association members listen to voice notes" on storage.objects;
create policy "Association members listen to voice notes" on storage.objects for select to authenticated using (
 bucket_id='mc-chat-voice' and exists(select 1 from public.mc_conversation_members m where m.conversation_id::text=(storage.foldername(name))[1] and m.user_id=(select auth.uid()))
);
do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='mc_messages') then
  alter publication supabase_realtime add table public.mc_messages;
 end if;
end; $$;
