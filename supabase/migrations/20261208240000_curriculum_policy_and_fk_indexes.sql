create index if not exists mc_competition_qualifications_source_stage_idx
  on public.mc_competition_qualifications(source_stage_id);
create index if not exists mc_competitions_created_by_idx
  on public.mc_competitions(created_by);
create index if not exists mc_lesson_topics_created_by_idx
  on public.mc_lesson_topics(created_by);
create index if not exists mc_lesson_topics_parent_idx
  on public.mc_lesson_topics(parent_topic_id) where parent_topic_id is not null;
create index if not exists mc_lesson_topics_updated_by_idx
  on public.mc_lesson_topics(updated_by) where updated_by is not null;
create index if not exists mc_lesson_videos_created_by_idx
  on public.mc_lesson_videos(created_by);
create index if not exists mc_lesson_videos_updated_by_idx
  on public.mc_lesson_videos(updated_by) where updated_by is not null;
create index if not exists mc_teacher_application_documents_reviewed_by_idx
  on public.mc_teacher_application_documents(reviewed_by) where reviewed_by is not null;

-- Keep published SELECT access separate from Director write permissions.
drop policy if exists "Director manages lesson topics" on public.mc_lesson_topics;
create policy "Director inserts lesson topics" on public.mc_lesson_topics for insert to authenticated
with check(public.mc_is_global_director());
create policy "Director updates lesson topics" on public.mc_lesson_topics for update to authenticated
using(public.mc_is_global_director()) with check(public.mc_is_global_director());
create policy "Director deletes lesson topics" on public.mc_lesson_topics for delete to authenticated
using(public.mc_is_global_director());

drop policy if exists "Director manages lesson videos" on public.mc_lesson_videos;
create policy "Director inserts lesson videos" on public.mc_lesson_videos for insert to authenticated
with check(public.mc_is_global_director());
create policy "Director updates lesson videos" on public.mc_lesson_videos for update to authenticated
using(public.mc_is_global_director()) with check(public.mc_is_global_director());
create policy "Director deletes lesson videos" on public.mc_lesson_videos for delete to authenticated
using(public.mc_is_global_director());
