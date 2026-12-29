-- Allow staff to resume TUS uploads and overwrite their own stable draft object paths.
-- The update policy is deliberately bucket-scoped; the bucket remains private.
do $$
begin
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
end $$;
