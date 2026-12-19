create table if not exists public.mc_chat_room_reads(
 user_id uuid not null references auth.users(id) on delete cascade,
 room_id text not null,
 last_read_at timestamptz not null default now(),
 primary key(user_id,room_id)
);
alter table public.mc_chat_room_reads enable row level security;
revoke all on public.mc_chat_room_reads from public,anon,authenticated;
create or replace function public.mc_mark_chat_room_read(p_room_id text)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or not exists(select 1 from public.mc_conversation_members where conversation_id::text=p_room_id and user_id=v_user) then raise exception 'You are not a member of this chat'; end if;
 insert into public.mc_chat_room_reads(user_id,room_id,last_read_at) values(v_user,p_room_id,now())
 on conflict(user_id,room_id) do update set last_read_at=excluded.last_read_at;
 return true;
end $$;
revoke all on function public.mc_mark_chat_room_read(text) from public,anon;
grant execute on function public.mc_mark_chat_room_read(text) to authenticated;
create or replace function public.mc_list_unread_chat_rooms()
returns table(room_id text,unread_count integer) language plpgsql stable security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null then raise exception 'Sign in required'; end if;
 return query
 select m.conversation_id::text,count(msg.id)::integer
 from public.mc_conversation_members m
 left join public.mc_chat_room_reads r on r.user_id=v_user and r.room_id=m.conversation_id::text
 left join public.mc_messages msg on msg.room_id=m.conversation_id::text and msg.sender_user_id<>v_user and msg.archived_at is null and msg.created_at>coalesce(r.last_read_at,m.joined_at,now())
 where m.user_id=v_user group by m.conversation_id;
end $$;
revoke all on function public.mc_list_unread_chat_rooms() from public,anon;
grant execute on function public.mc_list_unread_chat_rooms() to authenticated;