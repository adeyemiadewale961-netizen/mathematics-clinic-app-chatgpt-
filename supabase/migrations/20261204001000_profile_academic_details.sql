-- Extend Supabase profiles with the learner/staff details used by Mathematics Clinic.
-- Review only. Apply to a Supabase environment only after explicit owner approval.

alter table public.user_profiles
  add column if not exists gender text,
  add column if not exists birth_year integer,
  add column if not exists academic_level smallint;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.user_profiles'::regclass
      and conname = 'user_profiles_birth_year_check'
  ) then
    alter table public.user_profiles
      add constraint user_profiles_birth_year_check
      check (birth_year is null or birth_year between 1900 and extract(year from now())::integer);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.user_profiles'::regclass
      and conname = 'user_profiles_academic_level_check'
  ) then
    alter table public.user_profiles
      add constraint user_profiles_academic_level_check
      check (academic_level is null or academic_level in (1, 2, 3));
  end if;
end;
$$;

comment on column public.user_profiles.gender is
  'Optional profile information supplied by the account owner.';
comment on column public.user_profiles.birth_year is
  'Year of birth, stored instead of a fixed age so age does not become stale.';
comment on column public.user_profiles.academic_level is
  'Mathematics Clinic level: 1 Primary, 2 Junior Secondary, 3 Senior Secondary.';
