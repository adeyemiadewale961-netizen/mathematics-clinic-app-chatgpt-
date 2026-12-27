alter table public.mc_teacher_profiles
  add column if not exists approved_teaching_level smallint
  check (approved_teaching_level is null or approved_teaching_level between 1 and 3);
comment on column public.mc_teacher_profiles.approved_teaching_level is
  'The one teaching level approved by the Global Director for teacher-led tutorials.';
