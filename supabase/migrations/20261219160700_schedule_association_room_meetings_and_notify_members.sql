create table if not exists public.mc_chat_room_meetings(
 id uuid primary key default gen_random_uuid(),room_id text not null,
 purpose text not null check(length(btrim(purpose)) between 3 and 500),
 starts_at timestamptz not null,leader_label text not null check(length(btrim(leader_label)) between 2 and 120),
 created_by uuid not null references auth.users(id),status text not null default 'scheduled' check(status in ('scheduled','cancelled','completed')),created_at timestamptz not null default now()
);
create index if not exists mc_chat_room_meetings_next_idx on public.mc_chat_room_meetings(room_id,starts_at) where status='scheduled';
alter table public.mc_chat_room_meetings enable row level security;
revoke all on public.mc_chat_room_meetings from public,anon,authenticated;
create or replace function public.mc_list_chat_room_meetings(p_room_id text)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_result jsonb;
begin
 if v_user is null or not exists(select 1 from public.mc_conversation_members where conversation_id::text=p_room_id and user_id=v_user) then raise exception 'You are not a member of this room'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'purpose',m.purpose,'starts_at',m.starts_at,'leader_label',m.leader_label,'status',m.status) order by m.starts_at),'[]'::jsonb) into v_result
 from public.mc_chat_room_meetings m where m.room_id=p_room_id and m.status='scheduled' and m.starts_at>=now();
 return v_result;
end $$;
revoke all on function public.mc_list_chat_room_meetings(text) from public,anon;
grant execute on function public.mc_list_chat_room_meetings(text) to authenticated;
create or replace function public.mc_schedule_chat_room_meeting(p_room_id text,p_purpose text,p_starts_at timestamptz,p_leader_label text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_meeting public.mc_chat_room_meetings%rowtype; v_assoc text; v_room_title text; v_recipient record;
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Only authorised administrators can schedule a room meeting'; end if;
 if not exists(select 1 from public.mc_conversation_members where conversation_id::text=p_room_id and user_id=v_user) then raise exception 'Join the room before scheduling its meeting'; end if;
 if length(btrim(coalesce(p_purpose,'')))<3 or length(btrim(coalesce(p_leader_label,'')))<2 then raise exception 'Enter the meeting purpose and meeting leader'; end if;
 if p_starts_at<=now() then raise exception 'Choose a future meeting time'; end if;
 select association_id,title into v_assoc,v_room_title from public.mc_conversations where id::text=p_room_id;
 if v_assoc is null then raise exception 'Meetings can only be scheduled in an association room'; end if;
 insert into public.mc_chat_room_meetings(room_id,purpose,starts_at,leader_label,created_by) values(p_room_id,btrim(p_purpose),p_starts_at,btrim(p_leader_label),v_user) returning * into v_meeting;
 for v_recipient in
  select distinct x.user_id from (
   select cm.user_id from public.mc_conversation_members cm where cm.conversation_id::text=p_room_id
   union
   select i.user_id from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id and a.account_status='active'
   where (v_assoc='student' and a.account_role='student') or (v_assoc='student-teacher' and a.account_role in ('student','teacher'))
    or (v_assoc='teacher' and a.account_role='teacher') or (v_assoc='parent' and a.account_role='parent')
    or (v_assoc='pta' and a.account_role in ('parent','teacher'))
  ) x
 loop
  insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
  values(v_recipient.user_id,'meeting','New room meeting scheduled',
   'A meeting has been scheduled in '||coalesce(v_room_title,'your room')||'. Purpose: '||v_meeting.purpose||'. Time: '||to_char(v_meeting.starts_at at time zone 'Africa/Lagos','FMDay, DD Mon YYYY, HH12:MI AM')||'. Led by: '||v_meeting.leader_label||'.',
   jsonb_build_object('type','chat_meeting_scheduled','meeting_id',v_meeting.id,'room_id',p_room_id,'purpose',v_meeting.purpose,'starts_at',v_meeting.starts_at,'leader_label',v_meeting.leader_label),
   now(),'chat-meeting:'||v_meeting.id::text||':'||v_recipient.user_id::text)
  on conflict(idempotency_key) where idempotency_key is not null do nothing;
 end loop;
 return jsonb_build_object('id',v_meeting.id,'purpose',v_meeting.purpose,'starts_at',v_meeting.starts_at,'leader_label',v_meeting.leader_label,'status',v_meeting.status);
end $$;
revoke all on function public.mc_schedule_chat_room_meeting(text,text,timestamptz,text) from public,anon;
grant execute on function public.mc_schedule_chat_room_meeting(text,text,timestamptz,text) to authenticated;
create or replace function public.mc_cancel_chat_room_meeting(p_meeting_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Only authorised administrators can cancel a room meeting'; end if;
 update public.mc_chat_room_meetings set status='cancelled' where id=p_meeting_id and status='scheduled'; return found;
end $$;
revoke all on function public.mc_cancel_chat_room_meeting(uuid) from public,anon;
grant execute on function public.mc_cancel_chat_room_meeting(uuid) to authenticated;