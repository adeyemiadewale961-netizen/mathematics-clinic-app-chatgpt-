create or replace function public.mc_broadcast_chat_room_change()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_room text;
begin
  if tg_op='DELETE' then v_room:=old.room_id; else v_room:=new.room_id; end if;
  perform realtime.send(
    jsonb_build_object('room_id',v_room),
    'message_changed',
    'chat:'||v_room,
    true
  );
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.mc_broadcast_chat_room_change() from public,anon,authenticated;

drop trigger if exists mc_messages_broadcast_room_change on public.mc_messages;
create trigger mc_messages_broadcast_room_change
after insert or update or delete on public.mc_messages
for each row execute function public.mc_broadcast_chat_room_change();

drop trigger if exists mc_chat_room_settings_broadcast_change on public.mc_chat_room_settings;
create trigger mc_chat_room_settings_broadcast_change
after insert or update on public.mc_chat_room_settings
for each row execute function public.mc_broadcast_chat_room_change();

drop trigger if exists mc_chat_room_pins_broadcast_change on public.mc_chat_room_pins;
create trigger mc_chat_room_pins_broadcast_change
after insert or update or delete on public.mc_chat_room_pins
for each row execute function public.mc_broadcast_chat_room_change();

drop policy if exists "Chat members receive room change broadcasts" on realtime.messages;
create policy "Chat members receive room change broadcasts"
on realtime.messages for select to authenticated
using (
  extension='broadcast'
  and realtime.topic() like 'chat:%'
  and exists (
    select 1 from public.mc_conversation_members m
    where m.conversation_id::text=substring(realtime.topic() from 6)
      and m.user_id=(select auth.uid())
  )
);
grant select on realtime.messages to authenticated;
