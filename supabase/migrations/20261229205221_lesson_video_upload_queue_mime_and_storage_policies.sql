-- Private storage for source lesson videos and thumbnail files.
alter table public.mc_lesson_video_upload_jobs
  add column if not exists mime_type text not null default 'video/webm';

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.mc_lesson_video_upload_jobs'::regclass and conname='mc_lesson_video_upload_jobs_mime_type_check') then
    alter table public.mc_lesson_video_upload_jobs
      add constraint mc_lesson_video_upload_jobs_mime_type_check
      check (mime_type in ('video/webm','video/mp4','video/quicktime'));
  end if;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mc-lesson-video-drafts','mc-lesson-video-drafts',false,10737418240,
  array['video/webm','video/mp4','video/quicktime','image/jpeg','image/png']::text[])
on conflict (id) do update set
  public=false,
  file_size_limit=10737418240,
  allowed_mime_types=excluded.allowed_mime_types;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='mc_lesson_video_drafts_upload_staff') then
    create policy mc_lesson_video_drafts_upload_staff on storage.objects
      for insert to authenticated with check (
        bucket_id='mc-lesson-video-drafts' and exists (
          select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role in ('director','lead','admin')
        )
      );
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='mc_lesson_video_drafts_read_staff') then
    create policy mc_lesson_video_drafts_read_staff on storage.objects
      for select to authenticated using (
        bucket_id='mc-lesson-video-drafts' and exists (
          select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role in ('director','lead','admin')
        )
      );
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='mc_lesson_video_drafts_update_staff') then
    create policy mc_lesson_video_drafts_update_staff on storage.objects
      for update to authenticated using (
        bucket_id='mc-lesson-video-drafts' and exists (
          select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role in ('director','lead','admin')
        )
      ) with check (
        bucket_id='mc-lesson-video-drafts' and exists (
          select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role in ('director','lead','admin')
        )
      );
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='mc_lesson_video_drafts_delete_staff') then
    create policy mc_lesson_video_drafts_delete_staff on storage.objects
      for delete to authenticated using (
        bucket_id='mc-lesson-video-drafts' and exists (
          select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role in ('director','lead','admin')
        )
      );
  end if;
end $$;
