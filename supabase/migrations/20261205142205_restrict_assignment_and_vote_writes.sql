drop policy if exists "students submit own work" on public.mc_assignment_submissions;
create policy "students submit own work" on public.mc_assignment_submissions for insert to authenticated
with check(student_user_id=auth.uid() and public.mc_current_user_has_role(array['student'])
 and exists(select 1 from public.mc_assignments a where a.id=assignment_id and a.status='published'));
drop policy if exists "members vote once" on public.mc_poll_votes;
create policy "members vote once in open polls" on public.mc_poll_votes for insert to authenticated
with check(user_id=auth.uid() and exists(select 1 from public.mc_polls p where p.id=poll_id and p.status='open'));
drop policy if exists "members vote as themselves" on public.mc_video_clip_votes;
create policy "members vote for approved clips" on public.mc_video_clip_votes for insert to authenticated
with check(user_id=auth.uid() and exists(select 1 from public.mc_video_clips v where v.id=clip_id and v.status in ('approved','uploaded')));
