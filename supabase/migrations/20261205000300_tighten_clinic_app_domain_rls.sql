
drop policy if exists "students and assigned teachers update submissions" on public.mc_assignment_submissions;
drop policy if exists "assigned teachers and staff review submissions" on public.mc_assignment_submissions;
create policy "assigned teachers and staff review submissions" on public.mc_assignment_submissions
for update to authenticated using (
 exists(select 1 from public.mc_assignments a where a.id=assignment_id and a.teacher_user_id=auth.uid())
 or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])
) with check (
 exists(select 1 from public.mc_assignments a where a.id=assignment_id and a.teacher_user_id=auth.uid())
 or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])
);
drop policy if exists "messages visible to authenticated members" on public.mc_messages;
drop policy if exists "messages visible to sender and staff until room membership is connected" on public.mc_messages;
create policy "messages visible to sender and staff until room membership is connected" on public.mc_messages
for select to authenticated using(sender_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
drop policy if exists "polls visible to authenticated members" on public.mc_polls;
drop policy if exists "polls visible to creator and staff until room membership is connected" on public.mc_polls;
create policy "polls visible to creator and staff until room membership is connected" on public.mc_polls
for select to authenticated using(creator_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
drop policy if exists "poll options visible to members" on public.mc_poll_options;
drop policy if exists "poll options visible when poll is visible" on public.mc_poll_options;
create policy "poll options visible when poll is visible" on public.mc_poll_options
for select to authenticated using(exists(select 1 from public.mc_polls p where p.id=poll_id and (p.creator_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))));
drop policy if exists "poll votes visible to members" on public.mc_poll_votes;
drop policy if exists "poll votes visible when poll is visible" on public.mc_poll_votes;
create policy "poll votes visible when poll is visible" on public.mc_poll_votes
for select to authenticated using(exists(select 1 from public.mc_polls p where p.id=poll_id and (p.creator_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))));
drop policy if exists "staff manage advert status" on public.mc_adverts;
create policy "staff manage advert status" on public.mc_adverts
for update to authenticated using(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))
with check(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
drop policy if exists "owner and staff manage clips" on public.mc_video_clips;
create policy "staff manage clip review" on public.mc_video_clips
for update to authenticated using(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))
with check(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
drop policy if exists "author or staff manage association posts" on public.mc_association_posts;
create policy "staff moderate association posts" on public.mc_association_posts
for update to authenticated using(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))
with check(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
alter table public.mc_poll_options add constraint mc_poll_options_poll_id_id_unique unique(poll_id,id);
alter table public.mc_poll_votes add constraint mc_poll_votes_option_belongs_to_poll_fk
foreign key(poll_id,option_id) references public.mc_poll_options(poll_id,id) on delete cascade;
