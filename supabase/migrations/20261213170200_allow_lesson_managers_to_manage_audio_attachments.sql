drop policy if exists "Director uploads lesson audio" on storage.objects;
create policy "Authorized lesson managers upload lesson audio"
on storage.objects for insert to authenticated
with check (bucket_id = 'mc-lesson-audio' and public.mc_can_manage_lesson_videos());

drop policy if exists "Director updates lesson audio" on storage.objects;
create policy "Authorized lesson managers update lesson audio"
on storage.objects for update to authenticated
using (bucket_id = 'mc-lesson-audio' and public.mc_can_manage_lesson_videos())
with check (bucket_id = 'mc-lesson-audio' and public.mc_can_manage_lesson_videos());

drop policy if exists "Director deletes lesson audio" on storage.objects;
create policy "Authorized lesson managers delete lesson audio"
on storage.objects for delete to authenticated
using (bucket_id = 'mc-lesson-audio' and public.mc_can_manage_lesson_videos());

drop policy if exists "Signed-in users read published lesson audio" on storage.objects;
create policy "Members read published lesson audio and managers preview drafts"
on storage.objects for select to authenticated
using (
  bucket_id = 'mc-lesson-audio'
  and (
    exists (select 1 from public.mc_lesson_units u where u.audio_path = objects.name and u.is_published)
    or (
      public.mc_can_manage_lesson_videos()
      and exists (select 1 from public.mc_lesson_units u where u.audio_path = objects.name)
    )
  )
);