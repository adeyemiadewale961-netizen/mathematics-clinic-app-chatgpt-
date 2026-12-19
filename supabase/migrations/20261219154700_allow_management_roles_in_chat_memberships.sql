alter table public.mc_conversation_members
  drop constraint if exists mc_conversation_members_member_role_check;
alter table public.mc_conversation_members
  add constraint mc_conversation_members_member_role_check
  check (member_role = any (array[
    'owner','teacher','parent','student','member',
    'sender','recipient','director','lead','lead_admin','admin','manager'
  ]::text[]));
