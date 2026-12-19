alter table public.mc_messages
  add column if not exists anonymous_at_send boolean not null default false,
  add column if not exists identity_revealed_at timestamptz;

create table if not exists public.mc_chat_room_settings (
  room_id text primary key,
  anonymous_mode boolean not null default false,
  pinning_enabled boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.mc_chat_room_settings enable row level security;
revoke all on public.mc_chat_room_settings from public, anon, authenticated;
grant select on public.mc_chat_room_settings to authenticated;
drop policy if exists "chat members read room settings" on public.mc_chat_room_settings;
create policy "chat members read room settings" on public.mc_chat_room_settings
for select to authenticated using (
  exists(select 1 from public.mc_conversation_members m
    where m.conversation_id::text=mc_chat_room_settings.room_id and m.user_id=(select auth.uid()))
);

create table if not exists public.mc_chat_message_actions (
  message_id uuid not null references public.mc_messages(id) on delete cascade,
  user_id uuid not null,
  starred boolean not null default false,
  pinned_for_me boolean not null default false,
  hidden_for_me boolean not null default false,
  tag text,
  updated_at timestamptz not null default now(),
  primary key(message_id,user_id)
);
alter table public.mc_chat_message_actions enable row level security;
revoke all on public.mc_chat_message_actions from public, anon, authenticated;

create table if not exists public.mc_chat_room_pins (
  room_id text primary key,
  message_id uuid not null unique references public.mc_messages(id) on delete cascade,
  pinned_by uuid not null,
  pinned_at timestamptz not null default now()
);
alter table public.mc_chat_room_pins enable row level security;
revoke all on public.mc_chat_room_pins from public, anon, authenticated;

create or replace function public.mc_capture_chat_anonymity()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  select s.anonymous_mode into new.anonymous_at_send
  from public.mc_chat_room_settings s where s.room_id=new.room_id;
  new.anonymous_at_send:=coalesce(new.anonymous_at_send,false);
  return new;
end $$;
drop trigger if exists mc_messages_capture_anonymity on public.mc_messages;
create trigger mc_messages_capture_anonymity before insert on public.mc_messages
for each row execute function public.mc_capture_chat_anonymity();

create or replace function public.mc_get_chat_room_settings(p_room_id text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_row public.mc_chat_room_settings%rowtype;
begin
 if v_user is null or not exists(select 1 from public.mc_conversation_members where conversation_id::text=p_room_id and user_id=v_user) then
   raise exception 'You are not a member of this chat';
 end if;
 insert into public.mc_chat_room_settings(room_id) values(p_room_id) on conflict(room_id) do nothing;
 select * into v_row from public.mc_chat_room_settings where room_id=p_room_id;
 return jsonb_build_object('room_id',v_row.room_id,'anonymous_mode',v_row.anonymous_mode,
   'pinning_enabled',v_row.pinning_enabled,
   'can_manage',public.mc_management_role_for_user(v_user) is not null);
end $$;

create or replace function public.mc_set_chat_room_anonymity(p_room_id text,p_enabled boolean)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Only authorised administrators can change anonymity'; end if;
 if not exists(select 1 from public.mc_conversation_members where conversation_id::text=p_room_id and user_id=v_user) then raise exception 'Join the chat before changing its settings'; end if;
 insert into public.mc_chat_room_settings(room_id,anonymous_mode,updated_by,updated_at)
 values(p_room_id,p_enabled,v_user,now())
 on conflict(room_id) do update set anonymous_mode=excluded.anonymous_mode,updated_by=v_user,updated_at=now();
 return public.mc_get_chat_room_settings(p_room_id);
end $$;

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
 if not p_enabled then delete from public.mc_chat_room_pins where room_id=p_room_id; end if;
 return public.mc_get_chat_room_settings(p_room_id);
end $$;

create or replace function public.mc_set_chat_message_identity_reveal(p_message_id uuid,p_reveal boolean)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_room text;
begin
 if v_user is null or public.mc_management_role_for_user(v_user) is null then raise exception 'Only authorised administrators can reveal an anonymous sender'; end if;
 select room_id into v_room from public.mc_messages where id=p_message_id and archived_at is null;
 if v_room is null or not exists(select 1 from public.mc_conversation_members where conversation_id::text=v_room and user_id=v_user) then raise exception 'Message not found in an accessible chat'; end if;
 update public.mc_messages set identity_revealed_at=case when p_reveal then now() else null end where id=p_message_id;
 return true;
end $$;

create or replace function public.mc_set_chat_message_action(p_message_id uuid,p_action text,p_value text default null,p_enabled boolean default true)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_room text;
begin
 if v_user is null then raise exception 'Sign in to update message actions'; end if;
 select room_id into v_room from public.mc_messages where id=p_message_id and archived_at is null;
 if v_room is null or not exists(select 1 from public.mc_conversation_members where conversation_id::text=v_room and user_id=v_user) then raise exception 'Message not found in this chat'; end if;
 if p_action not in ('star','pin_me','tag','hide_me') then raise exception 'Unsupported message action'; end if;
 insert into public.mc_chat_message_actions(message_id,user_id) values(p_message_id,v_user) on conflict do nothing;
 if p_action='star' then update public.mc_chat_message_actions set starred=p_enabled,updated_at=now() where message_id=p_message_id and user_id=v_user;
 elsif p_action='pin_me' then update public.mc_chat_message_actions set pinned_for_me=p_enabled,updated_at=now() where message_id=p_message_id and user_id=v_user;
 elsif p_action='hide_me' then update public.mc_chat_message_actions set hidden_for_me=p_enabled,updated_at=now() where message_id=p_message_id and user_id=v_user;
 else update public.mc_chat_message_actions set tag=case when p_enabled then nullif(left(trim(coalesce(p_value,'')),40),'') else null end,updated_at=now() where message_id=p_message_id and user_id=v_user;
 end if;
 return true;
end $$;

create or replace function public.mc_set_chat_message_pin(p_message_id uuid,p_scope text,p_enabled boolean default true)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_room text; v_allowed boolean;
begin
 if v_user is null then raise exception 'Sign in to pin messages'; end if;
 select room_id into v_room from public.mc_messages where id=p_message_id and archived_at is null;
 if v_room is null or not exists(select 1 from public.mc_conversation_members where conversation_id::text=v_room and user_id=v_user) then raise exception 'Message not found in this chat'; end if;
 select pinning_enabled into v_allowed from public.mc_chat_room_settings where room_id=v_room;
 if coalesce(v_allowed,true)=false then raise exception 'Message pinning has been disabled by an administrator'; end if;
 if p_scope='everyone' then
   if public.mc_management_role_for_user(v_user) is null then raise exception 'Only authorised administrators can pin for everyone'; end if;
   if p_enabled then
     insert into public.mc_chat_room_pins(room_id,message_id,pinned_by,pinned_at)
     values(v_room,p_message_id,v_user,now())
     on conflict(room_id) do update set message_id=excluded.message_id,pinned_by=v_user,pinned_at=now();
   else delete from public.mc_chat_room_pins where room_id=v_room and message_id=p_message_id;
   end if;
 elsif p_scope='me' then
   perform public.mc_set_chat_message_action(p_message_id,'pin_me',null,p_enabled);
 else raise exception 'Choose pin for me or pin for everyone';
 end if;
 return true;
end $$;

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
 else
   perform public.mc_set_chat_message_action(p_message_id,'hide_me',null,true);
 end if;
 return true;
end $$;

create or replace function public.mc_list_association_messages(p_association_id text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_conversation uuid; v_user uuid:=auth.uid(); v_admin boolean;
begin
 if v_user is null then raise exception 'Sign in to view messages'; end if;
 v_conversation:=public.mc_open_association_conversation(p_association_id);
 v_admin:=public.mc_management_role_for_user(v_user) is not null;
 return coalesce((
  select jsonb_agg(jsonb_build_object(
   'id',m.id,
   'sender_user_id',case when m.anonymous_at_send and m.identity_revealed_at is null and not v_admin and m.sender_user_id<>v_user then null else m.sender_user_id end,
   'sender_name',case when m.anonymous_at_send and m.identity_revealed_at is null and not v_admin and m.sender_user_id<>v_user then 'Anonymous' else coalesce(a.full_name,'Member') end,
   'body',m.body,'voice_path',m.voice_path,'voice_seconds',m.voice_seconds,'voice_coins',m.voice_coins,
   'created_at',m.created_at,'anonymous_at_send',m.anonymous_at_send,'identity_revealed',m.identity_revealed_at is not null,
   'starred',coalesce(ua.starred,false),'pinned_for_me',coalesce(ua.pinned_for_me,false),
   'tag',ua.tag,'pinned_for_everyone',rp.message_id is not null
  ) order by m.created_at asc)
  from public.mc_messages m
  left join public.mc_clinic_identity_links l on l.user_id=m.sender_user_id
  left join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
  left join public.mc_chat_message_actions ua on ua.message_id=m.id and ua.user_id=v_user
  left join public.mc_chat_room_pins rp on rp.message_id=m.id and rp.room_id=m.room_id
  where m.room_id=v_conversation::text and m.archived_at is null and not coalesce(ua.hidden_for_me,false)
 ),'[]'::jsonb);
end $$;

create or replace function public.mc_list_staff_chat_messages(p_conversation_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null or not exists(select 1 from public.mc_conversation_members where conversation_id=p_conversation_id and user_id=v_user) then raise exception 'You are not a member of this staff conversation'; end if;
 if not exists(select 1 from public.mc_conversations c where c.id=p_conversation_id and (c.direct_key is not null or c.association_id like 'managers-%')) then raise exception 'This is not a management conversation'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
  'id',m.id,'sender_user_id',m.sender_user_id,'sender_name',coalesce(a.full_name,'Staff member'),
  'body',m.body,'voice_path',m.voice_path,'voice_seconds',m.voice_seconds,'created_at',m.created_at,
  'anonymous_at_send',m.anonymous_at_send,'identity_revealed',m.identity_revealed_at is not null,
  'starred',coalesce(ua.starred,false),'pinned_for_me',coalesce(ua.pinned_for_me,false),
  'tag',ua.tag,'pinned_for_everyone',rp.message_id is not null
 ) order by m.created_at)
 from public.mc_messages m
 left join public.mc_clinic_identity_links l on l.user_id=m.sender_user_id
 left join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
 left join public.mc_chat_message_actions ua on ua.message_id=m.id and ua.user_id=v_user
 left join public.mc_chat_room_pins rp on rp.message_id=m.id and rp.room_id=m.room_id
 where m.room_id=p_conversation_id::text and m.archived_at is null and not coalesce(ua.hidden_for_me,false)
 ),'[]'::jsonb);
end $$;

revoke all on function public.mc_get_chat_room_settings(text) from public,anon;
revoke all on function public.mc_set_chat_room_anonymity(text,boolean) from public,anon;
revoke all on function public.mc_set_chat_room_pinning(text,boolean) from public,anon;
revoke all on function public.mc_set_chat_message_identity_reveal(uuid,boolean) from public,anon;
revoke all on function public.mc_set_chat_message_action(uuid,text,text,boolean) from public,anon;
revoke all on function public.mc_set_chat_message_pin(uuid,text,boolean) from public,anon;
revoke all on function public.mc_delete_chat_message(uuid,boolean) from public,anon;
grant execute on function public.mc_get_chat_room_settings(text) to authenticated;
grant execute on function public.mc_set_chat_room_anonymity(text,boolean) to authenticated;
grant execute on function public.mc_set_chat_room_pinning(text,boolean) to authenticated;
grant execute on function public.mc_set_chat_message_identity_reveal(uuid,boolean) to authenticated;
grant execute on function public.mc_set_chat_message_action(uuid,text,text,boolean) to authenticated;
grant execute on function public.mc_set_chat_message_pin(uuid,text,boolean) to authenticated;
grant execute on function public.mc_delete_chat_message(uuid,boolean) to authenticated;
