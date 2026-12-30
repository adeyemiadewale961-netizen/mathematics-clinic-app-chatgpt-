create table if not exists public.mc_chat_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.mc_messages(id) on delete cascade,
  room_id text not null,
  sender_user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null check (size_bytes > 0),
  created_at timestamptz not null default now()
);
create index if not exists mc_chat_attachments_room_created_idx on public.mc_chat_attachments(room_id,created_at desc);
create index if not exists mc_chat_attachments_message_idx on public.mc_chat_attachments(message_id);
alter table public.mc_chat_attachments enable row level security;
drop policy if exists mc_chat_attachments_select_member on public.mc_chat_attachments;
create policy mc_chat_attachments_select_member on public.mc_chat_attachments for select to authenticated using (
 exists(select 1 from public.mc_conversation_members m where m.conversation_id::text=mc_chat_attachments.room_id and m.user_id=(select auth.uid()))
);
drop policy if exists mc_chat_attachments_insert_owner_enabled on public.mc_chat_attachments;
create policy mc_chat_attachments_insert_owner_enabled on public.mc_chat_attachments for insert to authenticated with check (
 sender_user_id=(select auth.uid())
 and exists(select 1 from public.mc_conversation_members m where m.conversation_id::text=mc_chat_attachments.room_id and m.user_id=(select auth.uid()))
 and exists(select 1 from public.mc_chat_room_settings s where s.room_id=mc_chat_attachments.room_id and s.file_upload_enabled=true)
 and exists(select 1 from public.mc_messages msg where msg.id=mc_chat_attachments.message_id and msg.room_id=mc_chat_attachments.room_id and msg.sender_user_id=(select auth.uid()))
);
drop policy if exists mc_chat_attachments_delete_owner_or_management on public.mc_chat_attachments;
create policy mc_chat_attachments_delete_owner_or_management on public.mc_chat_attachments for delete to authenticated using (
 sender_user_id=(select auth.uid()) or public.mc_management_role_for_user((select auth.uid())) is not null
);
grant select,insert,delete on public.mc_chat_attachments to authenticated;
drop policy if exists mc_quick_share_upload_member on storage.objects;
create policy mc_quick_share_upload_member on storage.objects for insert to authenticated with check (
 bucket_id='mc-quick-share'
 and split_part(name,'/',2)=(select auth.uid())::text
 and exists(select 1 from public.mc_conversation_members m where m.conversation_id::text=split_part(name,'/',1) and m.user_id=(select auth.uid()))
 and exists(select 1 from public.mc_chat_room_settings s where s.room_id=split_part(name,'/',1) and s.file_upload_enabled=true)
);
drop policy if exists mc_quick_share_read_member on storage.objects;
create policy mc_quick_share_read_member on storage.objects for select to authenticated using (
 bucket_id='mc-quick-share'
 and exists(select 1 from public.mc_conversation_members m where m.conversation_id::text=split_part(name,'/',1) and m.user_id=(select auth.uid()))
);
drop policy if exists mc_quick_share_delete_owner_or_management on storage.objects;
create policy mc_quick_share_delete_owner_or_management on storage.objects for delete to authenticated using (
 bucket_id='mc-quick-share'
 and (split_part(name,'/',2)=(select auth.uid())::text or public.mc_management_role_for_user((select auth.uid())) is not null)
);
