alter table public.mc_lesson_live_backups
  add column if not exists video_safety_status text not null default 'not_scanned',
  add column if not exists video_safety_report_id uuid references public.mc_video_safety_reports(id) on delete set null,
  add column if not exists video_safety_scanned_at timestamptz;

alter table public.mc_lesson_live_backups
  drop constraint if exists mc_lesson_live_backups_video_safety_status_check;

alter table public.mc_lesson_live_backups
  add constraint mc_lesson_live_backups_video_safety_status_check
  check (video_safety_status in ('not_scanned','scanning','passed','blocked','failed'));

create index if not exists mc_lesson_live_backups_safety_gate_idx
  on public.mc_lesson_live_backups(video_safety_status,status,target_kind);

comment on column public.mc_lesson_live_backups.video_safety_status is
  'Full-video safety review of the local encoder backup before replay is linked into Mathematics Clinic or the temporary Drive file is deleted.';
