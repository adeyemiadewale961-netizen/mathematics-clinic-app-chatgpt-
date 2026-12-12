-- Per-user chat blocking and message reporting for Mathematics Clinic.
create table if not exists public.mc_chat_user_blocks (
  blocker_user_id uuid not null references auth.users(id) on delete cascade,
  blocked_user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_user_id, blocked_user_id),
  constraint mc_chat_user_blocks_not_self check (blocker_user_id <> blocked_user_id)
);
create index if not exists mc_chat_user_blocks_blocked_idx
  on public.mc_chat_user_blocks(blocked_user_id);

alter table public.mc_chat_user_blocks enable row level security;
drop policy if exists "Users read their own chat blocks" on public.mc_chat_user_blocks;
create policy "Users read their own chat blocks"
  on public.mc_chat_user_blocks for select to authenticated
  using (blocker_user_id = (select auth.uid()));

create table if not exists public.mc_chat_message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null,
  reported_by uuid not null references auth.users(id) on delete cascade,
  reported_user_id uuid not null,
  message_excerpt text not null default '',
  reported_user_name text not null default 'Member',
  reason text not null check (reason in ('harassment','bullying','spam','inappropriate','threats','other')),
  details text not null default '',
  status text not null default 'open' check (status in ('open','reviewing','actioned','dismissed')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text not null default '',
  created_at timestamptz not null default now(),
  unique (message_id, reported_by),
  constraint mc_chat_report_details_length check (char_length(details) between 5 and 1000)
);
create index if not exists mc_chat_message_reports_status_created_idx
  on public.mc_chat_message_reports(status, created_at desc);
alter table public.mc_chat_message_reports enable row level security;
drop policy if exists "Users and moderators read chat reports" on public.mc_chat_message_reports;
create policy "Users and moderators read chat reports"
  on public.mc_chat_message_reports for select to authenticated
  using (
    reported_by = (select auth.uid())
    or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])
  );

create or replace function public.mc_block_chat_user(p_blocked_user_id uuid, p_blocked boolean default true)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Sign in to manage blocked members'; end if;
  if p_blocked_user_id is null or p_blocked_user_id = v_user then
    raise exception 'You cannot block your own account';
  end if;
  if coalesce(p_blocked, true) then
    if not exists (
      select 1
      from public.mc_conversation_members mine
      join public.mc_conversation_members theirs
        on theirs.conversation_id = mine.conversation_id
      where mine.user_id = v_user and theirs.user_id = p_blocked_user_id
    ) then
      raise exception 'You can only block a member who shares a chat with you';
    end if;
    insert into public.mc_chat_user_blocks(blocker_user_id, blocked_user_id)
    values (v_user, p_blocked_user_id)
    on conflict (blocker_user_id, blocked_user_id) do nothing;
  else
    delete from public.mc_chat_user_blocks
    where blocker_user_id = v_user and blocked_user_id = p_blocked_user_id;
  end if;
  return true;
end;
$$;

create or replace function public.mc_report_chat_message(
  p_message_id uuid,
  p_reason text default 'other',
  p_details text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_message public.mc_messages%rowtype;
  v_id uuid;
  v_duplicate boolean := false;
  v_reported_name text := 'Member';
begin
  if v_user is null then raise exception 'Sign in to report a message'; end if;
  if p_reason not in ('harassment','bullying','spam','inappropriate','threats','other') then
    raise exception 'Choose a valid report reason';
  end if;
  if char_length(trim(coalesce(p_details,''))) < 5 or char_length(trim(coalesce(p_details,''))) > 1000 then
    raise exception 'Report details must be between 5 and 1000 characters';
  end if;
  if (select count(*) from public.mc_chat_message_reports r
      where r.reported_by = v_user and r.created_at > now() - interval '24 hours') >= 20 then
    raise exception 'You have reached the daily message-report limit';
  end if;
  select * into v_message from public.mc_messages where id = p_message_id;
  if not found or v_message.sender_user_id = v_user then
    raise exception 'This message cannot be reported';
  end if;
  select coalesce(a.full_name,'Member') into v_reported_name
  from public.mc_clinic_identity_links l
  join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
  where l.user_id=v_message.sender_user_id;

  if not exists (
    select 1 from public.mc_conversation_members m
    where m.conversation_id::text = v_message.room_id and m.user_id = v_user
  ) then
    raise exception 'You cannot report a message outside your chat';
  end if;
  insert into public.mc_chat_message_reports(message_id, reported_by, reported_user_id, message_excerpt, reported_user_name, reason, details)
  values (p_message_id, v_user, v_message.sender_user_id, left(v_message.body,1000), coalesce(v_reported_name,'Member'), p_reason, trim(p_details))
  on conflict (message_id, reported_by) do nothing
  returning id into v_id;
  if v_id is null then
    v_duplicate := true;
    select id into v_id from public.mc_chat_message_reports
    where message_id = p_message_id and reported_by = v_user;
  end if;
  return jsonb_build_object('id',v_id,'duplicate',v_duplicate);
end;
$$;

-- Return blocked-message state so the member can still unblock someone from the chat.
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
  select public.mc_open_association_conversation(p_association_id) into v_conversation;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',m.id,
      'sender_user_id',m.sender_user_id,
      'sender_name',coalesce(a.full_name,'Member'),
      'body',case when exists(
        select 1 from public.mc_chat_user_blocks b
        where b.blocker_user_id=v_user and b.blocked_user_id=m.sender_user_id
      ) then '' else m.body end,
      'voice_path',case when exists(
        select 1 from public.mc_chat_user_blocks b
        where b.blocker_user_id=v_user and b.blocked_user_id=m.sender_user_id
      ) then null else m.voice_path end,
      'voice_seconds',m.voice_seconds,
      'voice_coins',m.voice_coins,
      'blocked_by_me',exists(
        select 1 from public.mc_chat_user_blocks b
        where b.blocker_user_id=v_user and b.blocked_user_id=m.sender_user_id
      ),
      'created_at',m.created_at
    ) order by m.created_at asc)
    from public.mc_messages m
    left join public.mc_clinic_identity_links l on l.user_id=m.sender_user_id
    left join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
    where m.room_id=v_conversation::text and m.archived_at is null
  ),'[]'::jsonb);
end;
$$;


create or replace function public.mc_review_chat_message_report(
  p_report_id uuid,
  p_status text,
  p_review_note text default ''
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Sign in to review chat reports'; end if;
  if not public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']) then
    raise exception 'You are not authorised to review chat reports';
  end if;
  if p_status not in ('reviewing','actioned','dismissed') then
    raise exception 'Choose a valid moderation status';
  end if;
  if char_length(coalesce(p_review_note,'')) > 1000 then
    raise exception 'The moderation note is too long';
  end if;
  update public.mc_chat_message_reports
  set status=p_status,
      reviewed_by=v_user,
      reviewed_at=now(),
      review_note=trim(coalesce(p_review_note,''))
  where id=p_report_id;
  if not found then raise exception 'The chat report was not found'; end if;
  return true;
end;
$$;

revoke all on function public.mc_review_chat_message_report(uuid,text,text) from public, anon;
grant execute on function public.mc_review_chat_message_report(uuid,text,text) to authenticated;

revoke all on function public.mc_block_chat_user(uuid,boolean) from public, anon;
revoke all on function public.mc_report_chat_message(uuid,text,text) from public, anon;
revoke all on function public.mc_list_association_messages(text) from public, anon;
grant execute on function public.mc_block_chat_user(uuid,boolean) to authenticated;
grant execute on function public.mc_report_chat_message(uuid,text,text) to authenticated;
grant execute on function public.mc_list_association_messages(text) to authenticated;
grant select on public.mc_chat_user_blocks to authenticated;
grant select on public.mc_chat_message_reports to authenticated;
