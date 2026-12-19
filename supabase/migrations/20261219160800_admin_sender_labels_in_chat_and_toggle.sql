alter table public.mc_chat_room_settings add column if not exists admin_label_enabled boolean not null default true;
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
 'admin_label_enabled',v_row.admin_label_enabled,'can_manage',public.mc_management_role_for_user(v_user) is not null);
end $$;
create or replace function public.mc_set_chat_room_controls(p_room_id text,p_chat_enabled boolean,p_voice_enabled boolean,p_speech_to_text_enabled boolean,p_student_chat_mode text default null,p_student_chat_start time default null,p_student_chat_end time default null,p_admin_label_enabled boolean default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Only authorised administrators can change chat controls'; end if;
 if not exists(select 1 from public.mc_conversation_members where conversation_id::text=p_room_id and user_id=v_user) then raise exception 'Join the chat before changing its settings'; end if;
 if p_student_chat_mode is not null and p_student_chat_mode not in ('scheduled','always','off') then raise exception 'Invalid student chat schedule'; end if;
 insert into public.mc_chat_room_settings(room_id,chat_enabled,voice_enabled,speech_to_text_enabled,student_chat_mode,student_chat_start,student_chat_end,admin_label_enabled,updated_by,updated_at)
 values(p_room_id,p_chat_enabled,p_voice_enabled,p_speech_to_text_enabled,coalesce(p_student_chat_mode,'scheduled'),coalesce(p_student_chat_start,time '17:00'),coalesce(p_student_chat_end,time '18:00'),coalesce(p_admin_label_enabled,true),v_user,now())
 on conflict(room_id) do update set chat_enabled=excluded.chat_enabled,voice_enabled=excluded.voice_enabled,speech_to_text_enabled=excluded.speech_to_text_enabled,
 student_chat_mode=coalesce(p_student_chat_mode,public.mc_chat_room_settings.student_chat_mode),student_chat_start=coalesce(p_student_chat_start,public.mc_chat_room_settings.student_chat_start),
 student_chat_end=coalesce(p_student_chat_end,public.mc_chat_room_settings.student_chat_end),admin_label_enabled=coalesce(p_admin_label_enabled,public.mc_chat_room_settings.admin_label_enabled),updated_by=v_user,updated_at=now();
 return public.mc_get_chat_room_settings(p_room_id);
end $$;
revoke all on function public.mc_set_chat_room_controls(text,boolean,boolean,boolean,text,time,time,boolean) from public,anon;
grant execute on function public.mc_set_chat_room_controls(text,boolean,boolean,boolean,text,time,time,boolean) to authenticated;
create or replace function public.mc_list_association_messages(p_association_id text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_conversation uuid; v_user uuid:=auth.uid(); v_admin boolean; v_admin_label boolean;
begin
 if v_user is null then raise exception 'Sign in to view messages'; end if;
 v_conversation:=public.mc_open_association_conversation(p_association_id);
 v_admin:=public.mc_management_role_for_user(v_user) is not null;
 insert into public.mc_chat_room_settings(room_id) values(v_conversation::text) on conflict(room_id) do nothing;
 select coalesce(admin_label_enabled,true) into v_admin_label from public.mc_chat_room_settings where room_id=v_conversation::text;
 return coalesce((
  select jsonb_agg(jsonb_build_object(
   'id',m.id,'sender_user_id',case when m.anonymous_at_send and m.identity_revealed_at is null and not v_admin and m.sender_user_id<>v_user then null else m.sender_user_id end,
   'sender_name',case when m.anonymous_at_send and m.identity_revealed_at is null and not v_admin and m.sender_user_id<>v_user then 'Anonymous' else coalesce(a.full_name,'Member') end,
   'sender_is_admin',v_admin_label and lower(coalesce(a.account_role,'')) in ('director','lead','lead_admin','admin','manager'),
   'body',m.body,'voice_path',m.voice_path,'voice_seconds',m.voice_seconds,'voice_coins',m.voice_coins,'created_at',m.created_at,
   'anonymous_at_send',m.anonymous_at_send,'identity_revealed',m.identity_revealed_at is not null,
   'starred',coalesce(ua.starred,false),'pinned_for_me',coalesce(ua.pinned_for_me,false),'tag',ua.tag,'pinned_for_everyone',rp.message_id is not null
  ) order by m.created_at asc)
  from public.mc_messages m left join public.mc_clinic_identity_links l on l.user_id=m.sender_user_id
  left join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
  left join public.mc_chat_message_actions ua on ua.message_id=m.id and ua.user_id=v_user
  left join public.mc_chat_room_pins rp on rp.message_id=m.id and rp.room_id=m.room_id
  where m.room_id=v_conversation::text and m.archived_at is null and not coalesce(ua.hidden_for_me,false)
 ),'[]'::jsonb);
end $$;
revoke all on function public.mc_list_association_messages(text) from public,anon;
grant execute on function public.mc_list_association_messages(text) to authenticated;