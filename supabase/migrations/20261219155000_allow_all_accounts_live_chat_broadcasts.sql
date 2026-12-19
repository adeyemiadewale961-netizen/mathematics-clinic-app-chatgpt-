alter table public.mc_chat_live_broadcast
  drop constraint if exists mc_chat_live_broadcast_audience_check;
alter table public.mc_chat_live_broadcast
  add constraint mc_chat_live_broadcast_audience_check
  check (audience = any (array['student','parent','teacher','all']::text[]));
drop policy if exists "Audience members and Director can view their live broadcast" on public.mc_chat_live_broadcast;
create policy "Audience members and Director can view their live broadcast"
on public.mc_chat_live_broadcast for select to authenticated
using (audience='all' or public.mc_current_user_has_role(array[audience]) or public.mc_current_user_has_role(array['director']));
