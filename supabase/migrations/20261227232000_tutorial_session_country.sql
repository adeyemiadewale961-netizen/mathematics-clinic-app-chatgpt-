alter table public.mc_teacher_tutorial_sessions
  add column if not exists country_code text not null default 'NG'
  check (country_code ~ '^[A-Z]{2}$');
