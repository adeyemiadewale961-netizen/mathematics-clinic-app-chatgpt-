alter table public.mc_lesson_video_upload_jobs
  alter column lesson_unit_id drop not null,
  add column if not exists target_kind text not null default 'lesson',
  add column if not exists counseling_topic_keys text[] not null default '{}'::text[],
  add column if not exists counseling_audience_roles text[] not null default array['all']::text[];

alter table public.mc_lesson_video_upload_jobs
  drop constraint if exists mc_lesson_video_upload_jobs_target_kind_check;
alter table public.mc_lesson_video_upload_jobs
  add constraint mc_lesson_video_upload_jobs_target_kind_check
  check (
    (target_kind='lesson' and lesson_unit_id is not null and cardinality(counseling_topic_keys)=0)
    or
    (target_kind='counseling' and lesson_unit_id is null and cardinality(counseling_topic_keys)>0
      and counseling_audience_roles <@ array['all','student','parent','teacher']::text[])
  );

alter table public.mc_youtube_live_sessions
  add column if not exists target_kind text not null default 'lesson',
  add column if not exists counseling_topic_keys text[] not null default '{}'::text[];
alter table public.mc_youtube_live_sessions
  drop constraint if exists mc_youtube_live_sessions_target_kind_check;
alter table public.mc_youtube_live_sessions
  add constraint mc_youtube_live_sessions_target_kind_check
  check ((target_kind='lesson' and cardinality(counseling_topic_keys)=0) or
         (target_kind='counseling' and cardinality(counseling_topic_keys)>0));

alter table public.mc_lesson_live_backups
  alter column lesson_unit_id drop not null,
  add column if not exists target_kind text not null default 'lesson',
  add column if not exists counseling_topic_keys text[] not null default '{}'::text[];
alter table public.mc_lesson_live_backups
  drop constraint if exists mc_lesson_live_backups_target_kind_check;
alter table public.mc_lesson_live_backups
  add constraint mc_lesson_live_backups_target_kind_check
  check ((target_kind='lesson' and lesson_unit_id is not null and cardinality(counseling_topic_keys)=0) or
         (target_kind='counseling' and lesson_unit_id is null and cardinality(counseling_topic_keys)>0));

comment on column public.mc_lesson_video_upload_jobs.target_kind is 'Whether a staged Drive video is being published as an academic lesson or a Counseling video.';
