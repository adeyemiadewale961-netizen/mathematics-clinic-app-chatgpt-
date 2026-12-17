alter table public.mc_research_settings
  add column if not exists include_location_in_reports boolean not null default false;
