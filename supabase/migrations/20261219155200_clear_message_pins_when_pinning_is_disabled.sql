create or replace function public.mc_set_chat_room_pinning(p_room_id text,p_enabled boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Only authorised administrators can change pin controls'; end if;
 if not exists(select 1 from public.mc_conversation_members where conversation_id::text=p_room_id and user_id=v_user) then raise exception 'Join the chat before changing its settings'; end if;
 insert into public.mc_chat_room_settings(room_id,pinning_enabled,updated_by,updated_at)
 values(p_room_id,p_enabled,v_user,now())
 on conflict(room_id) do update set pinning_enabled=excluded.pinning_enabled,updated_by=v_user,updated_at=now();
 if not p_enabled then
   delete from public.mc_chat_room_pins where room_id=p_room_id;
   update public.mc_chat_message_actions a set pinned_for_me=false,updated_at=now()
   where a.message_id in (select m.id from public.mc_messages m where m.room_id=p_room_id);
 end if;
 return public.mc_get_chat_room_settings(p_room_id);
end $$;
revoke all on function public.mc_set_chat_room_pinning(text,boolean) from public,anon;
grant execute on function public.mc_set_chat_room_pinning(text,boolean) to authenticated;
