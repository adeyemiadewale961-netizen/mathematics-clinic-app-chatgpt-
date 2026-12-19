create table if not exists public.mc_chat_room_invites(room_id text not null,user_id uuid not null references auth.users(id) on delete cascade,invited_by uuid not null references auth.users(id),expires_at timestamptz not null,purpose text not null default 'advisory',created_at timestamptz not null default now(),primary key(room_id,user_id));
alter table public.mc_chat_room_invites enable row level security;
revoke all on public.mc_chat_room_invites from public,anon,authenticated;
create table if not exists public.mc_student_advice_requests(
 id uuid primary key default gen_random_uuid(),requester_user_id uuid not null references auth.users(id) on delete cascade,
 requester_clinic_id text not null,requester_role text not null check(requester_role in ('parent','teacher')),
 academic_level smallint not null check(academic_level between 1 and 3),category text not null,other_category text,additional_note text,reason text not null,
 requested_methods text[] not null check(requested_methods <@ array['chat','voice_call','voice_note','video_call']::text[] and cardinality(requested_methods)>0),
 terms_accepted boolean not null default false,video_dress_acknowledged boolean not null default false,
 fee_amount_ngn integer not null default 4000 check(fee_amount_ngn=4000),
 payment_status text not null default 'awaiting_manual_verification' check(payment_status in ('awaiting_manual_verification','verified','rejected')),
 status text not null default 'pending_review' check(status in ('pending_review','approved','scheduled','rejected','completed','cancelled')),
 target_audience text not null default 'students' check(target_audience in ('students','parents')),
 approved_methods text[] not null default '{}' check(approved_methods <@ array['chat','voice_call','voice_note','video_call']::text[]),
 scheduled_at timestamptz,speaker_user_id uuid references auth.users(id),speaker_clinic_id text,speaker_name text,leader_label text,admin_note text,
 meeting_id uuid references public.mc_chat_room_meetings(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index if not exists mc_student_advice_requests_status_idx on public.mc_student_advice_requests(status,created_at desc);
alter table public.mc_student_advice_requests enable row level security;
revoke all on public.mc_student_advice_requests from public,anon,authenticated;
create or replace function public.mc_open_association_conversation(p_association_id text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_role text;v_status text;v_title text;v_conversation uuid;v_is_management boolean;v_invited boolean;
begin
 if v_user is null then raise exception 'Sign in to open this conversation';end if;
 select a.account_role,a.account_status into v_role,v_status from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=v_user;
 if v_role is null or v_status<>'active' then raise exception 'Your account is not active';end if;
 v_is_management:=public.mc_management_role_for_user(v_user) is not null;
 select exists(select 1 from public.mc_conversations c join public.mc_chat_room_invites i on i.room_id=c.id::text where c.association_id=p_association_id and i.user_id=v_user and i.expires_at>now()) into v_invited;
 if not ((v_role='student' and p_association_id in ('student','student-teacher')) or (v_role='teacher' and p_association_id in ('teacher','student-teacher','pta'))
  or (v_role='parent' and p_association_id in ('parent','pta')) or v_invited
  or (v_is_management and p_association_id in ('student','student-teacher','teacher','pta','parent'))) then raise exception 'This room is not available to your account';end if;
 v_title:=case p_association_id when 'student' then 'Math Room' when 'student-teacher' then 'Teachers'' Guidance Room' when 'teacher' then 'Teachers'' Room' when 'pta' then 'Parent–Teacher Association' when 'parent' then 'Parents'' Room' else null end;
 if v_title is null then raise exception 'Unknown room';end if;
 insert into public.mc_conversations(conversation_type,title,created_by,association_id) values('group',v_title,v_user,p_association_id) on conflict(association_id) where association_id is not null do nothing;
 select id into v_conversation from public.mc_conversations where association_id=p_association_id;
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) values(v_conversation,v_user,v_role) on conflict(conversation_id,user_id) do nothing;
 return v_conversation;
end $$;
revoke all on function public.mc_open_association_conversation(text) from public,anon;
grant execute on function public.mc_open_association_conversation(text) to authenticated;
create or replace function public.mc_submit_student_advice_request(p_academic_level smallint,p_category text,p_other_category text,p_additional_note text,p_reason text,p_requested_methods text[],p_terms_accepted boolean,p_video_dress_acknowledged boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_clinic_id text;v_role text;v_name text;v_request public.mc_student_advice_requests%rowtype;v_admin record;
begin
 if v_user is null then raise exception 'Sign in required';end if;
 select a.clinic_id,a.account_role,a.full_name into v_clinic_id,v_role,v_name from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=v_user and a.account_status='active';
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
 for v_admin in select distinct u.user_id from (
  select r.user_id from public.user_roles r where lower(r.role) in ('director','admin','lead_admin','lead')
  union select i.user_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where a.account_role in ('director','admin','lead_admin','lead') and a.account_status='active'
 ) u where u.user_id is not null loop
  insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
  values(v_admin.user_id,'important','New student advice request',coalesce(v_name,'A '||v_role)||' requested to advise students in Level '||p_academic_level||' on '||p_category||'. Fee: ₦4,000.',
   jsonb_build_object('type','student_advice_request','request_id',v_request.id,'requester_name',v_name,'requester_role',v_role,'requester_clinic_id',v_clinic_id),now(),
   'student-advice-request:'||v_request.id::text||':'||v_admin.user_id::text)
  on conflict(idempotency_key) where idempotency_key is not null do nothing;
 end loop;
 return jsonb_build_object('ok',true,'id',v_request.id,'fee_amount_ngn',4000,'status',v_request.status,'payment_status',v_request.payment_status);
end $$;
revoke all on function public.mc_submit_student_advice_request(smallint,text,text,text,text,text[],boolean,boolean) from public,anon;
grant execute on function public.mc_submit_student_advice_request(smallint,text,text,text,text,text[],boolean,boolean) to authenticated;
create or replace function public.mc_list_my_student_advice_requests()
returns jsonb language sql stable security definer set search_path=''
as $$ select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'academic_level',r.academic_level,'category',r.category,'other_category',r.other_category,'additional_note',r.additional_note,'reason',r.reason,'requested_methods',r.requested_methods,'approved_methods',r.approved_methods,'fee_amount_ngn',r.fee_amount_ngn,'payment_status',r.payment_status,'status',r.status,'target_audience',r.target_audience,'scheduled_at',r.scheduled_at,'speaker_name',r.speaker_name,'leader_label',r.leader_label,'admin_note',r.admin_note,'created_at',r.created_at) order by r.created_at desc),'[]'::jsonb) from public.mc_student_advice_requests r where r.requester_user_id=auth.uid(); $$;
revoke all on function public.mc_list_my_student_advice_requests() from public,anon;
grant execute on function public.mc_list_my_student_advice_requests() to authenticated;
create or replace function public.mc_list_student_advice_requests()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Administrator access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'requester_user_id',r.requester_user_id,'requester_name',a.full_name,'requester_role',r.requester_role,'requester_clinic_id',r.requester_clinic_id,'academic_level',r.academic_level,'category',r.category,'other_category',r.other_category,'additional_note',r.additional_note,'reason',r.reason,'requested_methods',r.requested_methods,'approved_methods',r.approved_methods,'fee_amount_ngn',r.fee_amount_ngn,'payment_status',r.payment_status,'status',r.status,'target_audience',r.target_audience,'scheduled_at',r.scheduled_at,'speaker_clinic_id',r.speaker_clinic_id,'speaker_name',r.speaker_name,'leader_label',r.leader_label,'admin_note',r.admin_note,'created_at',r.created_at) order by case r.status when 'pending_review' then 0 when 'approved' then 1 when 'scheduled' then 2 else 3 end,r.created_at desc) from public.mc_student_advice_requests r left join public.mc_clinic_identity_links l on l.user_id=r.requester_user_id left join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id),'[]'::jsonb);
end $$;
revoke all on function public.mc_list_student_advice_requests() from public,anon;
grant execute on function public.mc_list_student_advice_requests() to authenticated;
create or replace function public.mc_update_student_advice_request(p_request_id uuid,p_payment_status text default null,p_status text default null,p_scheduled_at timestamptz default null,p_target_audience text default null,p_approved_methods text[] default null,p_speaker_clinic_id text default null,p_leader_label text default null,p_admin_note text default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_request public.mc_student_advice_requests%rowtype;v_speaker_user uuid;v_speaker_role text;v_speaker_name text;v_room_assoc text;v_room_id uuid;v_meeting uuid;v_requester_role text;
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Administrator access required';end if;
 select * into v_request from public.mc_student_advice_requests where id=p_request_id for update;
 if not found then raise exception 'Advice request not found';end if;
 if p_payment_status is not null and p_payment_status not in ('awaiting_manual_verification','verified','rejected') then raise exception 'Invalid payment status';end if;
 if p_status is not null and p_status not in ('pending_review','approved','scheduled','rejected','completed','cancelled') then raise exception 'Invalid request status';end if;
 if p_target_audience is not null and p_target_audience not in ('students','parents') then raise exception 'Invalid audience';end if;
 if p_approved_methods is not null and (cardinality(p_approved_methods)=0 or not p_approved_methods <@ array['chat','voice_call','voice_note','video_call']::text[]) then raise exception 'Choose at least one approved method';end if;
 update public.mc_student_advice_requests set payment_status=coalesce(p_payment_status,payment_status),status=coalesce(p_status,status),scheduled_at=coalesce(p_scheduled_at,scheduled_at),target_audience=coalesce(p_target_audience,target_audience),approved_methods=coalesce(p_approved_methods,approved_methods),speaker_clinic_id=coalesce(p_speaker_clinic_id,speaker_clinic_id),leader_label=coalesce(p_leader_label,leader_label),admin_note=coalesce(p_admin_note,admin_note),updated_at=now() where id=p_request_id returning * into v_request;
 if v_request.status='scheduled' then
  if v_request.payment_status<>'verified' then raise exception 'Verify the ₦4,000 request fee before scheduling the session';end if;
  if v_request.scheduled_at is null or v_request.scheduled_at<=now() then raise exception 'Choose a future session time';end if;
  if cardinality(v_request.approved_methods)=0 then raise exception 'Select the approved session method';end if;
  v_room_assoc:=case when v_request.target_audience='students' then 'student' else 'parent' end;
  v_room_id:=public.mc_open_association_conversation(v_room_assoc);
  select account_role into v_requester_role from public.mc_clinic_accounts where clinic_id=v_request.requester_clinic_id;
  insert into public.mc_chat_room_invites(room_id,user_id,invited_by,expires_at,purpose) values(v_room_id::text,v_request.requester_user_id,v_user,v_request.scheduled_at+interval '3 hours','advisory')
   on conflict(room_id,user_id) do update set invited_by=v_user,expires_at=excluded.expires_at,purpose='advisory';
  insert into public.mc_conversation_members(conversation_id,user_id,member_role) values(v_room_id,v_request.requester_user_id,v_requester_role) on conflict(conversation_id,user_id) do nothing;
  if v_request.speaker_clinic_id is not null then
   select i.user_id,a.account_role,a.full_name into v_speaker_user,v_speaker_role,v_speaker_name from public.mc_clinic_accounts a join public.mc_clinic_auth_identities i on i.clinic_id=a.clinic_id
   where a.clinic_id=v_request.speaker_clinic_id and a.account_status='active' and a.account_role in ('teacher','parent') limit 1;
   if v_speaker_user is null then raise exception 'Speaker Clinic ID must belong to an active parent or teacher';end if;
   insert into public.mc_chat_room_invites(room_id,user_id,invited_by,expires_at,purpose) values(v_room_id::text,v_speaker_user,v_user,v_request.scheduled_at+interval '3 hours','advisory')
    on conflict(room_id,user_id) do update set invited_by=v_user,expires_at=excluded.expires_at,purpose='advisory';
   insert into public.mc_conversation_members(conversation_id,user_id,member_role) values(v_room_id,v_speaker_user,v_speaker_role) on conflict(conversation_id,user_id) do nothing;
   update public.mc_student_advice_requests set speaker_user_id=v_speaker_user,speaker_name=v_speaker_name where id=p_request_id returning * into v_request;
   insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
   values(v_speaker_user,'important','You have been invited to an advice session','You have been invited to join the '||v_request.target_audience||' advisory session on '||to_char(v_request.scheduled_at at time zone 'Africa/Lagos','FMDay, DD Mon YYYY, HH12:MI AM')||'. Please open the invited room.',
    jsonb_build_object('type','student_advice_invitation','request_id',v_request.id,'room_id',v_room_id::text,'room_association',v_room_assoc,'target_audience',v_request.target_audience,'scheduled_at',v_request.scheduled_at),now(),
    'student-advice-invite:'||v_request.id::text||':'||v_speaker_user::text) on conflict(idempotency_key) where idempotency_key is not null do nothing;
  end if;
  if v_request.meeting_id is null then
   v_meeting:=(public.mc_schedule_chat_room_meeting(v_room_id::text,'Advisory session · '||v_request.category,v_request.scheduled_at,coalesce(v_request.leader_label,v_request.speaker_name,'Mathematics Clinic'))->>'id')::uuid;
   update public.mc_student_advice_requests set meeting_id=v_meeting where id=p_request_id;
  else
   update public.mc_chat_room_meetings set starts_at=v_request.scheduled_at,leader_label=coalesce(v_request.leader_label,v_request.speaker_name,leader_label) where id=v_request.meeting_id and status='scheduled';
  end if;
  insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
  values(v_request.requester_user_id,'important','Your advice session is scheduled','Your request has been scheduled for '||to_char(v_request.scheduled_at at time zone 'Africa/Lagos','FMDay, DD Mon YYYY, HH12:MI AM')||'. Approved method(s): '||array_to_string(v_request.approved_methods,', ')||'.',
   jsonb_build_object('type','student_advice_scheduled','request_id',v_request.id,'scheduled_at',v_request.scheduled_at,'approved_methods',v_request.approved_methods,'room_id',v_room_id::text),now(),'student-advice-scheduled:'||v_request.id::text)
  on conflict(idempotency_key) where idempotency_key is not null do nothing;
 end if;
 return jsonb_build_object('ok',true,'id',v_request.id,'status',v_request.status,'payment_status',v_request.payment_status,'scheduled_at',v_request.scheduled_at);
end $$;
revoke all on function public.mc_update_student_advice_request(uuid,text,text,timestamptz,text,text[],text,text,text) from public,anon;
grant execute on function public.mc_update_student_advice_request(uuid,text,text,timestamptz,text,text[],text,text,text) to authenticated;