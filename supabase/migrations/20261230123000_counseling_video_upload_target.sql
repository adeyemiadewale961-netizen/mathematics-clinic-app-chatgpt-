alter table public.mc_lesson_video_upload_jobs
  add column if not exists counseling_video_id uuid references public.mc_lesson_videos(id) on delete set null;
