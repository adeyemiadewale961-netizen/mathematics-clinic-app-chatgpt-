create or replace function public.mc_invite_chat_room_speaker(p_room_id text,p_clinic_id text,p_expires_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_target_user uuid;v_role text;v_name text;v_assoc text;v_title text;v_expiry timestamptz;v_room uuid;
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Only authorised administrators can invite a speaker';end if;
 if not exists(select 1 from public.mc_conversation_members where conversation_id::text=p_room_id and user_id=v_user) then raise exception 'Join the room before inviting a speaker';end if;
 select id,association_id,title into v_room,v_assoc,v_title from public.mc_conversations where id::text=p_room_id;
 if v_assoc not in ('student','student-teacher','teacher','parent','pta') then raise exception 'This room does not support guest speakers';end if;
 select i.user_id,a.account_role,a.full_name into v_target_user,v_role,v_name from public.mc_clinic_accounts a join public.mc_clinic_auth_identities i on i.clinic_id=a.clinic_id
 where a.clinic_id=p_clinic_id and a.account_status='active' and a.account_role in ('parent','teacher') limit 1;
 if v_target_user is null then raise exception 'Enter an active Parent or Teacher Clinic ID';end if;
 v_expiry:=coalesce(p_expires_at,now()+interval '3 hours');
 if v_expiry<=now() or v_expiry>now()+interval '30 days' then raise exception 'Choose an invitation expiry within 30 days';end if;
 insert into public.mc_chat_room_invites(room_id,user_id,invited_by,expires_at,purpose) values(p_room_id,v_target_user,v_user,v_expiry,'room_advisory')
 on conflict(room_id,user_id) do update set invited_by=v_user,expires_at=excluded.expires_at,purpose='room_advisory';
 insert into public.mc_conversation_members(conversation_id,user_id,member_role) values(v_room,v_target_user,v_role) on conflict(conversation_id,user_id) do nothing;
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
 values(v_target_user,'important','You have been invited to a room','You have been invited to join '||coalesce(v_title,'a Mathematics Clinic room')||' as a guest speaker. Open this invitation to enter the room.',
 jsonb_build_object('type','chat_room_invitation','room_id',p_room_id,'room_association',v_assoc,'room_title',v_title,'expires_at',v_expiry),
 now(),'chat-room-invite:'||p_room_id||':'||v_target_user::text||':'||extract(epoch from v_expiry)::bigint::text)
 on conflict(idempotency_key) where idempotency_key is not null do nothing;
 return jsonb_build_object('ok',true,'user_id',v_target_user,'full_name',v_name,'role',v_role,'expires_at',v_expiry);
end $$;
revoke all on function public.mc_invite_chat_room_speaker(text,text,timestamptz) from public,anon;
grant execute on function public.mc_invite_chat_room_speaker(text,text,timestamptz) to authenticated;