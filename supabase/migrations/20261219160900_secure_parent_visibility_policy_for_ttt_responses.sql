create or replace function public.mc_ttt_is_parent_of_user(p_child_user_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select exists(
  select 1 from public.mc_clinic_auth_identities pi
  join public.mc_clinic_accounts pa on pa.clinic_id=pi.clinic_id and pa.account_role='parent' and pa.account_status='active'
  join public.mc_parent_child_links l on l.parent_clinic_id=pi.clinic_id
  join public.mc_clinic_auth_identities ci on ci.clinic_id=l.child_clinic_id
  where pi.user_id=auth.uid() and ci.user_id=p_child_user_id
 );
$$;
revoke all on function public.mc_ttt_is_parent_of_user(uuid) from public,anon;
grant execute on function public.mc_ttt_is_parent_of_user(uuid) to authenticated;
drop policy if exists "Learners and linked parents read TTT responses" on public.mc_ttt_alarm_responses;
create policy "Learners and linked parents read TTT responses" on public.mc_ttt_alarm_responses for select to authenticated
using(user_id=(select auth.uid()) or public.mc_ttt_is_parent_of_user(user_id));
drop policy if exists "Learners and linked parents read TTT snoozes" on public.mc_ttt_alarm_snoozes;
create policy "Learners and linked parents read TTT snoozes" on public.mc_ttt_alarm_snoozes for select to authenticated
using(user_id=(select auth.uid()) or public.mc_ttt_is_parent_of_user(user_id));