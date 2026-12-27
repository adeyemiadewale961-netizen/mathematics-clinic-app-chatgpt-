alter table public.mc_teacher_profiles
  add column if not exists state_of_residence text not null default '',
  add column if not exists years_experience smallint,
  add column if not exists strength_topics text[] not null default '{}',
  add column if not exists weak_topics text[] not null default '{}',
  add column if not exists reference_id text,
  add column if not exists demo_assignment_status text not null default 'not_assigned',
  add column if not exists demo_drive_folder_id text,
  add column if not exists demo_youtube_destination text,
  add column if not exists demo_assigned_at timestamptz,
  add column if not exists demo_reviewed_at timestamptz,
  add column if not exists demo_reviewed_by uuid references auth.users(id) on delete set null;
alter table public.mc_teacher_profiles
  add constraint mc_teacher_years_experience_range
  check (years_experience is null or years_experience between 0 and 80);
alter table public.mc_teacher_profiles
  add constraint mc_teacher_demo_status_valid
  check (demo_assignment_status in ('not_assigned','assigned','submitted','under_review','approved','revision_requested','declined'));
create unique index if not exists mc_teacher_reference_id_uq
  on public.mc_teacher_profiles(reference_id) where reference_id is not null;

insert into public.mc_pricing_services(service_key,display_name,description,billing_unit,active) values
('assignment_picture','Picture question assignment','Legacy picture-question assignment price, now represented in the central currency catalogue.','per_question',true),
('assignment_recorded_video','Recorded video solution assignment','Legacy recorded-video assignment price, now represented in the central currency catalogue.','per_question',true),
('assignment_live','Live assignment assistance','Legacy live assignment price. Checkout remains disabled until the Director enables it.','per_question',false)
on conflict(service_key) do nothing;

insert into public.mc_service_prices(service_key,currency_code,country_code,amount_minor,active)
select case service_type
  when 'picture' then 'assignment_picture'
  when 'recorded_video' then 'assignment_recorded_video'
  when 'live' then 'assignment_live'
end,
currency,'NG',amount_kobo,enabled
from public.mc_assignment_service_prices
where service_type in ('picture','recorded_video','live')
on conflict do nothing;

comment on column public.mc_teacher_profiles.approved_teaching_level is
  'One teaching level approved by the Global Director. Extension requests require explicit review.';
comment on column public.mc_teacher_profiles.reference_id is
  'Clinic-generated reference identifier for the teacher application and Director demo assignment.';
