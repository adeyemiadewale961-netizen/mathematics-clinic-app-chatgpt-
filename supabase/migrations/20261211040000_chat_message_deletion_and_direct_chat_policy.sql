-- Chat message deletion, moderation removal and role-based private-chat permissions.
alter table public.mc_messages
  add column if not exists deleted_for_everyone_at timestamptz,
  add column if not exists deleted_for_everyone_by uuid references auth.users(id) on delete set null,
  add column if not exists deleted_for_everyone_undo_until timestamptz;

create table if not exists public.mc_message_user_deletions (
  message_id uuid not null references public.mc_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  deleted_at timestamptz not null default now(),
  undo_until timestamptz not null,
  primary key (message_id,user_id)
);
alter table public.mc_message_user_deletions enable row level security;
revoke all on public.mc_message_user_deletions from public, anon, authenticated;
grant all on public.mc_message_user_deletions to service_role;

create or replace function public.mc_delete_association_message(
  p_message_id uuid,
  p_scope text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_message public.mc_messages%rowtype;
  v_is_member boolean;
  v_is_moderator boolean;
begin
  if v_user is null then raise exception 'Sign in to delete messages'; end if;
  if p_scope not in ('me','everyone') then raise exception 'Choose a valid deletion option'; end if;
  select * into v_message from public.mc_messages where id=p_message_id for update;
  if not found then raise exception 'Message not found'; end if;
  select exists(
    select 1 from public.mc_conversation_members cm
    where cm.conversation_id::text=v_message.room_id and cm.user_id=v_user
  ) into v_is_member;
  if not v_is_member then raise exception 'You are not a member of this conversation'; end if;
  v_is_moderator := public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']);
  if p_scope='me' then
    insert into public.mc_message_user_deletions(message_id,user_id,undo_until)
    values(p_message_id,v_user,now()+interval '5 seconds')
    on conflict(message_id,user_id) do update
      set deleted_at=now(),undo_until=now()+interval '5 seconds';
    return jsonb_build_object('ok',true,'scope','me');
  end if;
  if v_message.sender_user_id<>v_user and not v_is_moderator then
    raise exception 'Only the sender or an authorised moderator can delete this message for everyone';
  end if;
  if v_message.sender_user_id=v_user and not v_is_moderator
     and v_message.created_at < now()-interval '15 minutes' then
    raise exception 'You can delete your message for everyone only within 15 minutes';
  end if;
  if v_message.deleted_for_everyone_at is not null then
    raise exception 'This message has already been deleted for everyone';
  end if;
  update public.mc_messages
    set deleted_for_everyone_at=now(),
        deleted_for_everyone_by=v_user,
        deleted_for_everyone_undo_until=now()+interval '5 seconds'
    where id=p_message_id;
  return jsonb_build_object('ok',true,'scope','everyone');
end;
$$;

create or replace function public.mc_undo_association_message_delete(
  p_message_id uuid,
  p_scope text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Sign in to undo message deletion'; end if;
  if p_scope='me' then
    delete from public.mc_message_user_deletions
    where message_id=p_message_id and user_id=v_user and undo_until>=now();
    if not found then raise exception 'The three-second undo period has expired'; end if;
    return true;
  elsif p_scope='everyone' then
    update public.mc_messages
      set deleted_for_everyone_at=null,
          deleted_for_everyone_by=null,
          deleted_for_everyone_undo_until=null
    where id=p_message_id
      and deleted_for_everyone_by=v_user
      and deleted_for_everyone_undo_until>=now();
    if not found then raise exception 'The three-second undo period has expired'; end if;
    return true;
  end if;
  raise exception 'Choose a valid deletion option';
end;
$$;

create or replace function public.mc_list_association_messages(p_association_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conversation uuid;
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Sign in to view messages'; end if;
  v_conversation := public.mc_open_association_conversation(p_association_id);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',m.id,
      'sender_user_id',m.sender_user_id,
      'sender_name',coalesce(a.full_name,'Member'),
      'body',case
        when m.deleted_for_everyone_at is not null then ''
        when exists(select 1 from public.mc_chat_user_blocks b where b.blocker_user_id=v_user and b.blocked_user_id=m.sender_user_id) then ''
        else m.body end,
      'voice_path',case
        when m.deleted_for_everyone_at is not null then null
        when exists(select 1 from public.mc_chat_user_blocks b where b.blocker_user_id=v_user and b.blocked_user_id=m.sender_user_id) then null
        else m.voice_path end,
      'voice_seconds',m.voice_seconds,
      'voice_coins',m.voice_coins,
      'blocked_by_me',exists(select 1 from public.mc_chat_user_blocks b where b.blocker_user_id=v_user and b.blocked_user_id=m.sender_user_id),
      'deleted_for_everyone',m.deleted_for_everyone_at is not null,
      'created_at',m.created_at
    ) order by m.created_at asc)
    from public.mc_messages m
    left join public.mc_clinic_identity_links l on l.user_id=m.sender_user_id
    left join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
    where m.room_id=v_conversation::text
      and m.archived_at is null
      and not exists(select 1 from public.mc_message_user_deletions d where d.message_id=m.id and d.user_id=v_user)
  ),'[]'::jsonb);
end;
$$;

create or replace function public.mc_review_chat_message_report(
  p_report_id uuid,
  p_status text,
  p_review_note text default ''
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_message_id uuid;
begin
  if v_user is null then raise exception 'Sign in to review chat reports'; end if;
  if not public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']) then
    raise exception 'You are not authorised to review chat reports';
  end if;
  if p_status not in ('reviewing','actioned','dismissed') then raise exception 'Choose a valid moderation status'; end if;
  if char_length(coalesce(p_review_note,''))>1000 then raise exception 'The moderation note is too long'; end if;
  select message_id into v_message_id from public.mc_chat_message_reports where id=p_report_id;
  if not found then raise exception 'The chat report was not found'; end if;
  if p_status='actioned' then
    update public.mc_messages set archived_at=coalesce(archived_at,now()) where id=v_message_id;
  end if;
  update public.mc_chat_message_reports
    set status=p_status,reviewed_by=v_user,reviewed_at=now(),review_note=trim(coalesce(p_review_note,''))
    where id=p_report_id;
  return true;
end;
$$;

-- Private-chat policy: family-linked parent/child is allowed; peer chats are
-- opt-in and default OFF; student-to-student is never allowed.
create table if not exists public.mc_direct_chat_controls (
  id boolean primary key default true check (id),
  teacher_to_teacher_enabled boolean not null default false,
  parent_to_parent_enabled boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.mc_direct_chat_controls(id) values(true) on conflict(id) do nothing;
alter table public.mc_direct_chat_controls enable row level security;
drop policy if exists "Authenticated users read private-chat availability" on public.mc_direct_chat_controls;
create policy "Authenticated users read private-chat availability" on public.mc_direct_chat_controls
  for select to authenticated using (true);
revoke all on public.mc_direct_chat_controls from public, anon, authenticated;
grant select on public.mc_direct_chat_controls to authenticated;

create or replace function public.mc_set_direct_chat_control(p_relation text,p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.mc_current_user_has_role(array['director']) then
    raise exception 'Only the Director can change private-chat permissions';
  end if;
  if p_relation='teacher_to_teacher' then
    update public.mc_direct_chat_controls set teacher_to_teacher_enabled=p_enabled,updated_by=auth.uid(),updated_at=now() where id=true;
  elsif p_relation='parent_to_parent' then
    update public.mc_direct_chat_controls set parent_to_parent_enabled=p_enabled,updated_by=auth.uid(),updated_at=now() where id=true;
  else
    raise exception 'This private-chat permission cannot be changed';
  end if;
  return true;
end;
$$;

create or replace function public.mc_can_start_direct_chat(p_target_user_id uuid)
returns boolean
language plpgsql
security definer
stable
set search_path = ''
as $$
declare
  v_me_clinic text;
  v_target_clinic text;
  v_me_role text;
  v_target_role text;
  v_teacher_enabled boolean;
  v_parent_enabled boolean;
begin
  if auth.uid() is null or p_target_user_id is null or p_target_user_id=auth.uid() then return false; end if;
  select l.clinic_id,a.account_role into v_me_clinic,v_me_role
  from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
  where l.user_id=auth.uid() and a.account_status='active';
  select l.clinic_id,a.account_role into v_target_clinic,v_target_role
  from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
  where l.user_id=p_target_user_id and a.account_status='active';
  if v_me_role is null or v_target_role is null then return false; end if;
  if v_me_role='student' or v_target_role='student' then
    return exists(
      select 1 from public.mc_parent_child_links f
      where (f.parent_clinic_id=v_me_clinic and f.child_clinic_id=v_target_clinic)
         or (f.parent_clinic_id=v_target_clinic and f.child_clinic_id=v_me_clinic)
    ) and (v_me_role='parent' or v_target_role='parent');
  end if;
  select teacher_to_teacher_enabled,parent_to_parent_enabled
    into v_teacher_enabled,v_parent_enabled
  from public.mc_direct_chat_controls where id=true;
  if v_me_role='teacher' and v_target_role='teacher' then return coalesce(v_teacher_enabled,false); end if;
  if v_me_role='parent' and v_target_role='parent' then return coalesce(v_parent_enabled,false); end if;
  return false;
end;
$$;

revoke all on function public.mc_delete_association_message(uuid,text) from public,anon;
revoke all on function public.mc_undo_association_message_delete(uuid,text) from public,anon;
revoke all on function public.mc_list_association_messages(text) from public,anon;
revoke all on function public.mc_review_chat_message_report(uuid,text,text) from public,anon;
revoke all on function public.mc_set_direct_chat_control(text,boolean) from public,anon;
revoke all on function public.mc_can_start_direct_chat(uuid) from public,anon;
grant execute on function public.mc_delete_association_message(uuid,text) to authenticated;
grant execute on function public.mc_undo_association_message_delete(uuid,text) to authenticated;
grant execute on function public.mc_list_association_messages(text) to authenticated;
grant execute on function public.mc_review_chat_message_report(uuid,text,text) to authenticated;
grant execute on function public.mc_set_direct_chat_control(text,boolean) to authenticated;
grant execute on function public.mc_can_start_direct_chat(uuid) to authenticated;
