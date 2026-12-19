alter table public.mc_chat_room_settings
 add column if not exists chat_enabled boolean not null default true,
 add column if not exists voice_enabled boolean not null default true,
 add column if not exists speech_to_text_enabled boolean not null default true,
 add column if not exists student_chat_mode text not null default 'scheduled' check(student_chat_mode in ('scheduled','always','off')),
 add column if not exists student_chat_start time not null default time '17:00',
 add column if not exists student_chat_end time not null default time '18:00';
create or replace function public.mc_get_chat_room_settings(p_room_id text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_row public.mc_chat_room_settings%rowtype;
begin
 if v_user is null or not exists(select 1 from public.mc_conversation_members where conversation_id::text=p_room_id and user_id=v_user) then raise exception 'You are not a member of this chat'; end if;
 insert into public.mc_chat_room_settings(room_id) values(p_room_id) on conflict(room_id) do nothing;
 select * into v_row from public.mc_chat_room_settings where room_id=p_room_id;
 return jsonb_build_object('room_id',v_row.room_id,'anonymous_mode',v_row.anonymous_mode,'pinning_enabled',v_row.pinning_enabled,
 'chat_enabled',v_row.chat_enabled,'voice_enabled',v_row.voice_enabled,'speech_to_text_enabled',v_row.speech_to_text_enabled,
 'student_chat_mode',v_row.student_chat_mode,'student_chat_start',v_row.student_chat_start,'student_chat_end',v_row.student_chat_end,
 'can_manage',public.mc_management_role_for_user(v_user) is not null);
end $$;
revoke all on function public.mc_get_chat_room_settings(text) from public,anon;
grant execute on function public.mc_get_chat_room_settings(text) to authenticated;
create or replace function public.mc_set_chat_room_controls(p_room_id text,p_chat_enabled boolean,p_voice_enabled boolean,p_speech_to_text_enabled boolean,p_student_chat_mode text default null,p_student_chat_start time default null,p_student_chat_end time default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Only authorised administrators can change chat controls'; end if;
 if not exists(select 1 from public.mc_conversation_members where conversation_id::text=p_room_id and user_id=v_user) then raise exception 'Join the chat before changing its settings'; end if;
 if p_student_chat_mode is not null and p_student_chat_mode not in ('scheduled','always','off') then raise exception 'Invalid student chat schedule'; end if;
 insert into public.mc_chat_room_settings(room_id,chat_enabled,voice_enabled,speech_to_text_enabled,student_chat_mode,student_chat_start,student_chat_end,updated_by,updated_at)
 values(p_room_id,p_chat_enabled,p_voice_enabled,p_speech_to_text_enabled,coalesce(p_student_chat_mode,'scheduled'),coalesce(p_student_chat_start,time '17:00'),coalesce(p_student_chat_end,time '18:00'),v_user,now())
 on conflict(room_id) do update set chat_enabled=excluded.chat_enabled,voice_enabled=excluded.voice_enabled,speech_to_text_enabled=excluded.speech_to_text_enabled,
 student_chat_mode=coalesce(p_student_chat_mode,public.mc_chat_room_settings.student_chat_mode),
 student_chat_start=coalesce(p_student_chat_start,public.mc_chat_room_settings.student_chat_start),
 student_chat_end=coalesce(p_student_chat_end,public.mc_chat_room_settings.student_chat_end),updated_by=v_user,updated_at=now();
 return public.mc_get_chat_room_settings(p_room_id);
end $$;
revoke all on function public.mc_set_chat_room_controls(text,boolean,boolean,boolean,text,time,time) from public,anon;
grant execute on function public.mc_set_chat_room_controls(text,boolean,boolean,boolean,text,time,time) to authenticated;
create or replace function public.mc_open_association_conversation(p_association_id text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_role text; v_status text; v_title text; v_conversation uuid; v_is_management boolean;
begin
 if v_user is null then raise exception 'Sign in to open this conversation'; end if;
 select a.account_role,a.account_status into v_role,v_status from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=v_user;
 if v_role is null or v_status<>'active' then raise exception 'Your account is not active'; end if;
 v_is_management:=public.mc_management_role_for_user(v_user) is not null;
 if not ((v_role='student' and p_association_id in ('student','student-teacher'))
  or (v_role='teacher' and p_association_id in ('teacher','student-teacher','pta'))
  or (v_role='parent' and p_association_id in ('parent','pta'))
  or (v_is_management and p_association_id in ('student','student-teacher','teacher','pta','parent'))) then raise exception 'This room is not available to your account'; end if;
 v_title:=case p_association_id when 'student' then 'Math Room' when 'student-teacher' then 'Teachers'' Guidance Room'
  when 'teacher' then 'Teachers'' Room' when 'pta' then 'Parent–Teacher Association' when 'parent' then 'Parents'' Room' else null end;
 if v_title is null then raise exception 'Unknown room'; end if;
 insert into public.mc_conversations(conversation_type,title,created_by,association_id) values('group',v_title,v_user,p_association_id)
 on conflict(association_id) where association_id is not null do nothing;
 select id into v_conversation from public.mc_conversations where association_id=p_association_id;
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) values(v_conversation,v_user,v_role) on conflict(conversation_id,user_id) do nothing;
 return v_conversation;
end $$;
revoke all on function public.mc_open_association_conversation(text) from public,anon;
grant execute on function public.mc_open_association_conversation(text) to authenticated;
create or replace function public.mc_send_association_message(p_association_id text,p_body text default '',p_voice_path text default null,p_voice_seconds integer default null,p_idempotency_key text default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_role text; v_conversation uuid; v_settings public.mc_chat_room_settings%rowtype; v_fee integer:=0; v_message public.mc_messages%rowtype; v_wallet jsonb; v_key text; v_local_time time;
begin
 if v_user is null then raise exception 'Sign in to send a message'; end if;
 select a.account_role into v_role from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=v_user and a.account_status='active';
 if v_role is null then raise exception 'Your account is not active'; end if;
 v_conversation:=public.mc_open_association_conversation(p_association_id);
 insert into public.mc_chat_room_settings(room_id) values(v_conversation::text) on conflict(room_id) do nothing;
 select * into v_settings from public.mc_chat_room_settings where room_id=v_conversation::text;
 if not v_settings.chat_enabled and public.mc_management_role_for_user(v_user) is null then raise exception 'Messaging is temporarily paused by the administrator'; end if;
 if p_voice_path is not null and not v_settings.voice_enabled and public.mc_management_role_for_user(v_user) is null then raise exception 'Voice notes are temporarily disabled by the administrator'; end if;
 if v_role='student' and p_association_id='student' and public.mc_management_role_for_user(v_user) is null then
  if v_settings.student_chat_mode='off' then raise exception 'Student chat is currently closed'; end if;
  if v_settings.student_chat_mode='scheduled' then
   v_local_time:=(now() at time zone 'Africa/Lagos')::time;
   if not(v_local_time>=v_settings.student_chat_start and v_local_time<v_settings.student_chat_end) then
    raise exception 'Math Room messaging is open daily from % to % Nigeria time',to_char(v_settings.student_chat_start,'HH12:MI AM'),to_char(v_settings.student_chat_end,'HH12:MI AM');
   end if;
  end if;
 end if;
 if length(trim(coalesce(p_body,'')))=0 and p_voice_path is null then raise exception 'Write a message or record a voice note'; end if;
 if p_voice_path is not null then
  if p_voice_seconds is null or p_voice_seconds<1 or p_voice_seconds>60 then raise exception 'Voice notes can be up to one minute'; end if;
  if split_part(p_voice_path,'/',1)<>v_conversation::text or split_part(p_voice_path,'/',2)<>v_user::text then raise exception 'Invalid voice note'; end if;
  v_fee:=greatest(1,ceil(p_voice_seconds*10.0/60.0)::integer);
  if not coalesce((select charges_enabled from public.mc_coin_charge_controls where id=true),false) then v_fee:=0; end if;
 end if;
 v_key:=coalesce(nullif(trim(p_idempotency_key),''),'association-message:'||gen_random_uuid()::text);
 if length(v_key)<8 or length(v_key)>200 then raise exception 'Invalid message reference'; end if;
 select * into v_message from public.mc_messages where sender_user_id=v_user and idempotency_key=v_key;
 if found then return jsonb_build_object('id',v_message.id,'duplicate',true); end if;
 if v_fee>0 then v_wallet:=public.mc_wallet_post_transaction(v_user,-v_fee,'chat_voice_message','chat-voice:'||v_key,v_user,'association_chat',v_conversation::text,jsonb_build_object('voice_seconds',p_voice_seconds,'rate_per_minute',10)); end if;
 insert into public.mc_messages(room_id,sender_user_id,body,voice_path,voice_seconds,voice_coins,idempotency_key)
 values(v_conversation::text,v_user,coalesce(p_body,''),p_voice_path,p_voice_seconds,v_fee,v_key) returning * into v_message;
 return jsonb_build_object('id',v_message.id,'duplicate',false,'voice_coins',v_fee,'wallet_balance',case when v_wallet is null then null else v_wallet->'balance' end);
end $$;
revoke all on function public.mc_send_association_message(text,text,text,integer,text) from public,anon;
grant execute on function public.mc_send_association_message(text,text,text,integer,text) to authenticated;