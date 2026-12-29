-- Drafts are durable queue entries but must not be picked up by the worker.
alter table public.mc_lesson_video_upload_jobs
  drop constraint if exists mc_lesson_video_upload_jobs_status_check;
alter table public.mc_lesson_video_upload_jobs
  add constraint mc_lesson_video_upload_jobs_status_check
  check (status in ('draft','queued','uploading','completed','failed','cancelled'));

drop index if exists public.mc_lesson_video_upload_jobs_one_active_per_unit;
create unique index mc_lesson_video_upload_jobs_one_active_per_unit
  on public.mc_lesson_video_upload_jobs(lesson_unit_id)
  where status in ('draft','queued','uploading');
