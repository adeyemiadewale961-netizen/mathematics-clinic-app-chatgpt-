alter table public.mc_lesson_video_upload_jobs
  add column if not exists video_safety_status text not null default 'pending',
  add column if not exists video_safety_scanned_at timestamptz,
  add column if not exists video_safety_report_id uuid references public.mc_video_safety_reports(id) on delete set null;

alter table public.mc_lesson_video_upload_jobs
  drop constraint if exists mc_lesson_video_upload_jobs_video_safety_status_check;

alter table public.mc_lesson_video_upload_jobs
  add constraint mc_lesson_video_upload_jobs_video_safety_status_check
  check (video_safety_status in ('pending','scanning','passed','blocked','failed'));

create index if not exists mc_lesson_video_upload_jobs_safety_gate_idx
  on public.mc_lesson_video_upload_jobs(video_safety_status, status, scheduled_at);

comment on column public.mc_lesson_video_upload_jobs.video_safety_status is
  'Server-side Gemini full-video safety gate. Only passed jobs may transfer to YouTube.';
