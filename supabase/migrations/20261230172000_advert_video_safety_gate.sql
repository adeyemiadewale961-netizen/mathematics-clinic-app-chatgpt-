alter table public.mc_drive_media
  add column if not exists video_safety_status text not null default 'not_scanned',
  add column if not exists video_safety_report_id uuid references public.mc_video_safety_reports(id) on delete set null,
  add column if not exists video_safety_scanned_at timestamptz;

alter table public.mc_drive_media
  drop constraint if exists mc_drive_media_video_safety_status_check;

alter table public.mc_drive_media
  add constraint mc_drive_media_video_safety_status_check
  check (video_safety_status in ('not_scanned','scanning','passed','blocked','failed'));

create index if not exists mc_drive_media_video_safety_idx
  on public.mc_drive_media(media_kind,review_status,video_safety_status);

comment on column public.mc_drive_media.video_safety_status is
  'AI full-video safety gate. Existing approved advert videos are scanned before their next playback; new uploads are scanned before administrator approval.';
