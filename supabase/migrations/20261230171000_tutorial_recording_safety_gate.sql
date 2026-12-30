alter table public.mc_teacher_tutorial_recording_uploads
  add column if not exists video_safety_status text not null default 'pending',
  add column if not exists video_safety_report_id uuid references public.mc_video_safety_reports(id) on delete set null,
  add column if not exists video_safety_scanned_at timestamptz;

alter table public.mc_teacher_tutorial_recording_uploads
  drop constraint if exists mc_teacher_tutorial_recording_uploads_video_safety_status_check;

alter table public.mc_teacher_tutorial_recording_uploads
  add constraint mc_teacher_tutorial_recording_uploads_video_safety_status_check
  check (video_safety_status in ('pending','scanning','passed','blocked','failed'));

create index if not exists mc_teacher_tutorial_recording_safety_idx
  on public.mc_teacher_tutorial_recording_uploads(video_safety_status,status);

comment on column public.mc_teacher_tutorial_recording_uploads.video_safety_status is
  'Full-video Gemini safety gate. Public Drive permission is withheld until the complete recording passes.';
