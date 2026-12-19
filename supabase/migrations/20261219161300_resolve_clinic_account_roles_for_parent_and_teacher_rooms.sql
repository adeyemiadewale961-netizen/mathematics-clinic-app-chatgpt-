create or replace function public.mc_open_association_conversation(p_association_id text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_role text;v_status text;v_title text;v_conversation uuid;v_is_management boolean;v_invited boolean;
begin
 if v_user is null then raise exception 'Sign in to open this conversation';end if;
 select a.account_role,a.account_status into v_role,v_status from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where i.user_id=v_user limit 1;
 if v_role is null then select a.account_role,a.account_status into v_role,v_status from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=v_user limit 1;end if;
 if v_role is null or v_status<>'active' then raise exception 'Your account is not active';end if;
 v_is_management:=public.mc_management_role_for_user(v_user) is not null;
 select exists(select 1 from public.mc_conversations c join public.mc_chat_room_invites i on i.room_id=c.id::text where c.association_id=p_association_id and i.user_id=v_user and i.expires_at>now()) into v_invited;
 if not ((v_role='student' and p_association_id in ('student','student-teacher')) or (v_role='teacher' and p_association_id in ('teacher','student-teacher','pta')) or (v_role='parent' and p_association_id in ('parent','pta')) or v_invited or (v_is_management and p_association_id in ('student','student-teacher','teacher','pta','parent'))) then raise exception 'This room is not available to your account';end if;
 v_title:=case p_association_id when 'student' then 'Math Room' when 'student-teacher' then 'Teachers'' Guidance Room' when 'teacher' then 'Teachers'' Room' when 'pta' then 'Parent–Teacher Association' when 'parent' then 'Parents'' Room' else null end;
 if v_title is null then raise exception 'Unknown room';end if;
 insert into public.mc_conversations(conversation_type,title,created_by,association_id) values('group',v_title,v_user,p_association_id) on conflict(association_id) where association_id is not null do nothing;
 select id into v_conversation from public.mc_conversations where association_id=p_association_id;
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) values(v_conversation,v_user,v_role) on conflict(conversation_id,user_id) do nothing;
 return v_conversation;
end $$;
create or replace function public.mc_send_association_message(p_association_id text,p_body text default '',p_voice_path text default null,p_voice_seconds integer default null,p_idempotency_key text default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_role text;v_conversation uuid;v_settings public.mc_chat_room_settings%rowtype;v_fee integer:=0;v_message public.mc_messages%rowtype;v_wallet jsonb;v_key text;v_local_time time;
begin
 if v_user is null then raise exception 'Sign in to send a message';end if;
 select a.account_role into v_role from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where i.user_id=v_user limit 1;
 if v_role is null then select a.account_role into v_role from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=v_user limit 1;end if;
 if v_role is null then raise exception 'Your account is not active';end if;
 v_conversation:=public.mc_open_association_conversation(p_association_id);
 insert into public.mc_chat_room_settings(room_id) values(v_conversation::text) on conflict(room_id) do nothing;
 select * into v_settings from public.mc_chat_room_settings where room_id=v_conversation::text;
 if not v_settings.chat_enabled and public.mc_management_role_for_user(v_user) is null then raise exception 'Messaging is temporarily paused by the administrator';end if;
 if p_voice_path is not null and not v_settings.voice_enabled and public.mc_management_role_for_user(v_user) is null then raise exception 'Voice notes are temporarily disabled by the administrator';end if;
 if v_role='student' and p_association_id='student' and public.mc_management_role_for_user(v_user) is null then
  if v_settings.student_chat_mode='off' then raise exception 'Student chat is currently closed';end if;
  if v_settings.student_chat_mode='scheduled' then v_local_time:=(now() at time zone 'Africa/Lagos')::time;
   if not(v_local_time>=v_settings.student_chat_start and v_local_time<v_settings.student_chat_end) then raise exception 'Math Room messaging is open daily from % to % Nigeria time',to_char(v_settings.student_chat_start,'HH12:MI AM'),to_char(v_settings.student_chat_end,'HH12:MI AM');end if;
  end if;
 end if;
 if length(trim(coalesce(p_body,'')))=0 and p_voice_path is null then raise exception 'Write a message or record a voice note';end if;
 if p_voice_path is not null then
  if p_voice_seconds is null or p_voice_seconds<1 or p_voice_seconds>60 then raise exception 'Voice notes can be up to one minute';end if;
  if split_part(p_voice_path,'/',1)<>v_conversation::text or split_part(p_voice_path,'/',2)<>v_user::text then raise exception 'Invalid voice note';end if;
  v_fee:=greatest(1,ceil(p_voice_seconds*10.0/60.0)::integer);
  if not coalesce((select charges_enabled from public.mc_coin_charge_controls where id=true),false) then v_fee:=0;end if;
 end if;
 v_key:=coalesce(nullif(trim(p_idempotency_key),''),'association-message:'||gen_random_uuid()::text);
 if length(v_key)<8 or length(v_key)>200 then raise exception 'Invalid message reference';end if;
 select * into v_message from public.mc_messages where sender_user_id=v_user and idempotency_key=v_key;
 if found then return jsonb_build_object('id',v_message.id,'duplicate',true);end if;
 if v_fee>0 then v_wallet:=public.mc_wallet_post_transaction(v_user,-v_fee,'chat_voice_message','chat-voice:'||v_key,v_user,'association_chat',v_conversation::text,jsonb_build_object('voice_seconds',p_voice_seconds,'rate_per_minute',10));end if;
 insert into public.mc_messages(room_id,sender_user_id,body,voice_path,voice_seconds,voice_coins,idempotency_key) values(v_conversation::text,v_user,coalesce(p_body,''),p_voice_path,p_voice_seconds,v_fee,v_key) returning * into v_message;
 return jsonb_build_object('id',v_message.id,'duplicate',false,'voice_coins',v_fee,'wallet_balance',case when v_wallet is null then null else v_wallet->'balance' end);
end $$;
create or replace function public.mc_list_association_messages(p_association_id text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_conversation uuid;v_user uuid:=auth.uid();v_admin boolean;v_admin_label boolean;
begin
 if v_user is null then raise exception 'Sign in to view messages';end if;
 v_conversation:=public.mc_open_association_conversation(p_association_id);
 v_admin:=public.mc_management_role_for_user(v_user) is not null;
 insert into public.mc_chat_room_settings(room_id) values(v_conversation::text) on conflict(room_id) do nothing;
 select coalesce(admin_label_enabled,true) into v_admin_label from public.mc_chat_room_settings where room_id=v_conversation::text;
 return coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'sender_user_id',case when m.anonymous_at_send and m.identity_revealed_at is null and not v_admin and m.sender_user_id<>v_user then null else m.sender_user_id end,
  'sender_name',case when m.anonymous_at_send and m.identity_revealed_at is null and not v_admin and m.sender_user_id<>v_user then 'Anonymous' else coalesce(a.full_name,'Member') end,
  'sender_is_admin',v_admin_label and lower(coalesce(a.account_role,'')) in ('director','lead','lead_admin','admin','manager'),
  'body',m.body,'voice_path',m.voice_path,'voice_seconds',m.voice_seconds,'voice_coins',m.voice_coins,'created_at',m.created_at,'anonymous_at_send',m.anonymous_at_send,'identity_revealed',m.identity_revealed_at is not null,
  'starred',coalesce(ua.starred,false),'pinned_for_me',coalesce(ua.pinned_for_me,false),'tag',ua.tag,'pinned_for_everyone',rp.message_id is not null)
  order by m.created_at asc) from public.mc_messages m left join public.mc_clinic_auth_identities i on i.user_id=m.sender_user_id
  left join public.mc_clinic_identity_links l on l.user_id=m.sender_user_id left join public.mc_clinic_accounts a on a.clinic_id=coalesce(i.clinic_id,l.clinic_id)
  left join public.mc_chat_message_actions ua on ua.message_id=m.id and ua.user_id=v_user left join public.mc_chat_room_pins rp on rp.message_id=m.id and rp.room_id=m.room_id
  where m.room_id=v_conversation::text and m.archived_at is null and not coalesce(ua.hidden_for_me,false)),'[]'::jsonb);
end $$;
create or replace function public.mc_submit_student_advice_request(p_academic_level smallint,p_category text,p_other_category text,p_additional_note text,p_reason text,p_requested_methods text[],p_terms_accepted boolean,p_video_dress_acknowledged boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_clinic_id text;v_role text;v_name text;v_request public.mc_student_advice_requests%rowtype;v_admin record;
begin
 if v_user is null then raise exception 'Sign in required';end if;
 select a.clinic_id,a.account_role,a.full_name into v_clinic_id,v_role,v_name from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where i.user_id=v_user limit 1;
 if v_clinic_id is null then select a.clinic_id,a.account_role,a.full_name into v_clinic_id,v_role,v_name from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=v_user limit 1;end if;
 if v_role not in ('parent','teacher') then raise exception 'Only parent and teacher accounts can request to advise students';end if;
 if p_academic_level not between 1 and 3 then raise exception 'Choose academic level 1, 2 or 3';end if;
 if p_category not in ('Academics','Moral guidance','Sexual purity','Premarital sex','Homework and assignments','Showing respect','Lateness to school','Attendance','Study habits','Bullying and peer pressure','Discipline','Career guidance','Digital responsibility','Other') then raise exception 'Choose a valid advice category';end if;
 if length(btrim(coalesce(p_reason,'')))<5 then raise exception 'Explain the reason for your request';end if;
 if p_category='Other' and length(btrim(coalesce(p_other_category,'')))<2 then raise exception 'Describe the other advice topic';end if;
 if not coalesce(p_terms_accepted,false) then raise exception 'Please accept the student guidance rules';end if;
 if 'video_call'=any(coalesce(p_requested_methods,'{}'::text[])) and not coalesce(p_video_dress_acknowledged,false) then raise exception 'Please acknowledge the video-session dress requirement';end if;
 if coalesce(cardinality(p_requested_methods),0)=0 or not p_requested_methods <@ array['chat','voice_call','voice_note','video_call']::text[] then raise exception 'Choose at least one preferred session method';end if;
 insert into public.mc_student_advice_requests(requester_user_id,requester_clinic_id,requester_role,academic_level,category,other_category,additional_note,reason,requested_methods,terms_accepted,video_dress_acknowledged)
 values(v_user,v_clinic_id,v_role,p_academic_level,p_category,nullif(btrim(p_other_category),''),nullif(btrim(p_additional_note),''),btrim(p_reason),p_requested_methods,true,coalesce(p_video_dress_acknowledged,false)) returning * into v_request;
 for v_admin in select distinct u.user_id from (select r.user_id from public.user_roles r where lower(r.role) in ('director','admin','lead_admin','lead') union select i.user_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where a.account_role in ('director','admin','lead_admin','lead') and a.account_status='active') u where u.user_id is not null loop
  insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
  values(v_admin.user_id,'important','New student advice request',coalesce(v_name,'A '||v_role)||' requested to advise students in Level '||p_academic_level||' on '||p_category||'. Fee: ₦4,000.',
   jsonb_build_object('type','student_advice_request','request_id',v_request.id,'requester_name',v_name,'requester_role',v_role,'requester_clinic_id',v_clinic_id),now(),'student-advice-request:'||v_request.id::text||':'||v_admin.user_id::text)
  on conflict(idempotency_key) where idempotency_key is not null do nothing;
 end loop;
 return jsonb_build_object('ok',true,'id',v_request.id,'fee_amount_ngn',4000,'status',v_request.status,'payment_status',v_request.payment_status);
end $$;
create or replace function public.mc_list_student_advice_requests()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Administrator access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'requester_user_id',r.requester_user_id,'requester_name',a.full_name,'requester_role',r.requester_role,'requester_clinic_id',r.requester_clinic_id,'academic_level',r.academic_level,'category',r.category,'other_category',r.other_category,'additional_note',r.additional_note,'reason',r.reason,'requested_methods',r.requested_methods,'approved_methods',r.approved_methods,'fee_amount_ngn',r.fee_amount_ngn,'payment_status',r.payment_status,'status',r.status,'target_audience',r.target_audience,'scheduled_at',r.scheduled_at,'speaker_clinic_id',r.speaker_clinic_id,'speaker_name',r.speaker_name,'leader_label',r.leader_label,'admin_note',r.admin_note,'created_at',r.created_at)
  order by case r.status when 'pending_review' then 0 when 'approved' then 1 when 'scheduled' then 2 else 3 end,r.created_at desc)
  from public.mc_student_advice_requests r left join public.mc_clinic_auth_identities i on i.user_id=r.requester_user_id left join public.mc_clinic_identity_links l on l.user_id=r.requester_user_id left join public.mc_clinic_accounts a on a.clinic_id=coalesce(i.clinic_id,l.clinic_id)),'[]'::jsonb);
end $$;