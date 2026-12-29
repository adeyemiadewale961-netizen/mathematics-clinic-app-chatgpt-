-- Staging is a resumable pre-queue state and must never be picked up by the YouTube worker.
alter table public.mc_lesson_video_upload_jobs
  drop constraint if exists mc_lesson_video_upload_jobs_status_check;
alter table public.mc_lesson_video_upload_jobs
  add constraint mc_lesson_video_upload_jobs_status_check
  check (status in ('staging','queued','uploading','completed','failed','cancelled'));

create index if not exists mc_lesson_video_upload_jobs_staging_idx
  on public.mc_lesson_video_upload_jobs(user_id,updated_at desc)
  where status='staging';
