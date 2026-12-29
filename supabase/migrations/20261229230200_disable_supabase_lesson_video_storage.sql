-- Lesson video bytes must never be uploaded to Supabase Storage.
-- Keep read/delete policies for any small legacy thumbnail references, but remove write access.
drop policy if exists mc_lesson_video_drafts_upload_staff on storage.objects;
drop policy if exists mc_lesson_video_drafts_update_staff on storage.objects;

-- The Drive-to-YouTube worker is now Drive-only; this bucket is no longer a video source.
