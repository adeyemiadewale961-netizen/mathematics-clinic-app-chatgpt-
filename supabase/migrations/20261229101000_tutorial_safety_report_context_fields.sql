alter table public.mc_tutorial_safety_reports
  add column if not exists tutorial_title text not null default '',
  add column if not exists tutorial_topic text not null default '',
  add column if not exists teacher_clinic_id text not null default '';
