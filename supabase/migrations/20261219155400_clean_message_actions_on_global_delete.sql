create or replace function public.mc_delete_chat_message(p_message_id uuid,p_for_everyone boolean default false)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_sender uuid; v_room text;
begin
 if v_user is null then raise exception 'Sign in to delete messages'; end if;
 select sender_user_id,room_id into v_sender,v_room from public.mc_messages where id=p_message_id and archived_at is null;
 if v_room is null or not exists(select 1 from public.mc_conversation_members where conversation_id::text=v_room and user_id=v_user) then raise exception 'Message not found in this chat'; end if;
 if p_for_everyone then
   if v_sender<>v_user and public.mc_management_role_for_user(v_user) is null then raise exception 'You can only delete your own messages'; end if;
   update public.mc_messages set archived_at=now() where id=p_message_id;
   delete from public.mc_chat_room_pins where message_id=p_message_id;
   delete from public.mc_chat_message_actions where message_id=p_message_id;
 else
   perform public.mc_set_chat_message_action(p_message_id,'hide_me',null,true);
 end if;
 return true;
end $$;
revoke all on function public.mc_delete_chat_message(uuid,boolean) from public,anon;
grant execute on function public.mc_delete_chat_message(uuid,boolean) to authenticated;
