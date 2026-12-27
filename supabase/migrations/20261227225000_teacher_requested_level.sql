alter table public.mc_teacher_profiles
  add column if not exists requested_teaching_level smallint
  check (requested_teaching_level is null or requested_teaching_level between 1 and 3);
comment on column public.mc_teacher_profiles.requested_teaching_level is
  'The one level requested by the teacher in their application; only approved_teaching_level grants permission to teach.';
