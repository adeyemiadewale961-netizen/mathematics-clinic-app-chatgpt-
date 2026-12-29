-- Keep the private editable source and optional thumbnail associated with each lesson.
alter table public.mc_lesson_units
  add column if not exists source_video_path text,
  add column if not exists thumbnail_path text;
