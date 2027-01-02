alter table public.mc_lesson_units
  add column if not exists youtube_start_seconds integer not null default 0,
  add column if not exists youtube_end_seconds integer,
  add column if not exists intro_youtube_video_id text,
  add column if not exists intro_duration_seconds integer not null default 5,
  add column if not exists outro_youtube_video_id text,
  add column if not exists outro_duration_seconds integer not null default 5;

alter table public.mc_lesson_units
  drop constraint if exists mc_lesson_units_youtube_segment_bounds_check,
  drop constraint if exists mc_lesson_units_intro_duration_check,
  drop constraint if exists mc_lesson_units_outro_duration_check;

alter table public.mc_lesson_units
  add constraint mc_lesson_units_youtube_segment_bounds_check
    check (youtube_start_seconds >= 0 and (youtube_end_seconds is null or youtube_end_seconds > youtube_start_seconds)),
  add constraint mc_lesson_units_intro_duration_check
    check (intro_duration_seconds between 1 and 30),
  add constraint mc_lesson_units_outro_duration_check
    check (outro_duration_seconds between 1 and 30);

comment on column public.mc_lesson_units.youtube_start_seconds is
  'Start offset in seconds within the reusable master YouTube video for this lesson unit.';
comment on column public.mc_lesson_units.youtube_end_seconds is
  'Optional exclusive stop point in seconds within the master YouTube video for this lesson unit.';
comment on column public.mc_lesson_units.intro_youtube_video_id is
  'Optional YouTube Short played before the lesson segment.';
comment on column public.mc_lesson_units.outro_youtube_video_id is
  'Optional YouTube Short played after the lesson segment.';
