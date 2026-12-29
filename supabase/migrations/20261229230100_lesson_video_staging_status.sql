-- Preserve the existing draft state while adding a resumable Drive staging state.
alter table public.mc_lesson_video_upload_jobs
  drop constraint if exists mc_lesson_video_upload_jobs_status_check;
alter table public.mc_lesson_video_upload_jobs
  add constraint mc_lesson_video_upload_jobs_status_check
  check (status in ('draft','staging','queued','uploading','completed','failed','cancelled'));

create index if not exists mc_lesson_video_upload_jobs_staging_idx
  on public.mc_lesson_video_upload_jobs(user_id,updated_at desc)
  where status='staging';
