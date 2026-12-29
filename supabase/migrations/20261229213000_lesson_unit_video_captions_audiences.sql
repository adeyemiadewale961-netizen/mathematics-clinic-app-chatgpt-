alter table public.mc_lesson_units
  add column if not exists caption text not null default '',
  add column if not exists audience_roles text[] not null default array['student','parent','teacher']::text[],
  add column if not exists academic_levels smallint[] not null default array[1,2,3]::smallint[],
  add column if not exists content_kind text not null default 'lesson';

alter table public.mc_lesson_units
  drop constraint if exists mc_lesson_units_content_kind_check;

alter table public.mc_lesson_units
  add constraint mc_lesson_units_content_kind_check
  check (content_kind in ('lesson','classwork'));

alter table public.mc_lesson_units
  drop constraint if exists mc_lesson_units_audience_roles_check;

alter table public.mc_lesson_units
  add constraint mc_lesson_units_audience_roles_check
  check (
    cardinality(audience_roles) > 0
    and audience_roles <@ array['student','parent','teacher','director']::text[]
  );

alter table public.mc_lesson_units
  drop constraint if exists mc_lesson_units_academic_levels_check;

alter table public.mc_lesson_units
  add constraint mc_lesson_units_academic_levels_check
  check (
    cardinality(academic_levels) > 0
    and academic_levels <@ array[1,2,3]::smallint[]
  );

comment on column public.mc_lesson_units.caption is
  'Director-authored or Gemini-assisted caption displayed with the lesson video.';
comment on column public.mc_lesson_units.audience_roles is
  'Explicit role audiences allowed to view this lesson unit.';
comment on column public.mc_lesson_units.academic_levels is
  'Academic levels allowed to view this lesson unit.';
comment on column public.mc_lesson_units.content_kind is
  'Whether the video is a normal lesson or a classwork resource.';
