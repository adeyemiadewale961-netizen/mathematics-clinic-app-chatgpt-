alter table public.mc_research_projects
  add column if not exists anonymous boolean not null default false;

alter table public.mc_research_projects
  add column if not exists research_code text;

alter table public.mc_research_settings
  add column if not exists per_state_fee_ngn integer not null default 0
  check (per_state_fee_ngn >= 0);

alter table public.mc_research_settings
  add column if not exists multi_role_fee_ngn integer not null default 0
  check (multi_role_fee_ngn >= 0);

update public.mc_research_settings
set result_view_fee_ngn = 200,
    result_pdf_fee_ngn = 1000,
    updated_at = now()
where id = true;

update public.mc_research_projects
set research_code = 'MCN-' || upper(substr(replace(id::text, '-', ''), 1, 10))
where research_code is null;

create unique index if not exists mc_research_projects_research_code_uidx
  on public.mc_research_projects(research_code);

alter table public.mc_research_settings alter column result_view_fee_ngn set default 200;
alter table public.mc_research_settings alter column result_pdf_fee_ngn set default 1000;
