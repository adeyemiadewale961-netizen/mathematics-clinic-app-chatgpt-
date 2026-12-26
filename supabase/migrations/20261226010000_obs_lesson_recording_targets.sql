alter table public.mc_youtube_live_sessions
  add column if not exists lesson_unit_id uuid references public.mc_lesson_units(id) on delete set null,
  add column if not exists publish_at timestamptz,
  add column if not exists privacy_status text not null default 'unlisted';

alter table public.mc_youtube_live_sessions
  add constraint mc_youtube_live_sessions_privacy_status_check
  check (privacy_status in ('private','unlisted'));

create index if not exists mc_youtube_live_sessions_lesson_unit_idx
  on public.mc_youtube_live_sessions(lesson_unit_id);

comment on column public.mc_youtube_live_sessions.lesson_unit_id is
  'Optional lesson unit this OBS recording belongs to; the finished YouTube replay is linked to the unit after scheduling.';
comment on column public.mc_youtube_live_sessions.publish_at is
  'Scheduled public release time for a private OBS replay.';
comment on column public.mc_youtube_live_sessions.privacy_status is
  'YouTube visibility selected before the OBS broadcast: private archive or unlisted live meeting.';
