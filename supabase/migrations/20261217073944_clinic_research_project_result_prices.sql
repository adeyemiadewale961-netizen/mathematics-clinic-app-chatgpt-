alter table public.mc_research_projects
  add column if not exists result_view_price_ngn integer,
  add column if not exists result_pdf_price_ngn integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mc_research_view_price_nonnegative') then
    alter table public.mc_research_projects
      add constraint mc_research_view_price_nonnegative
      check (result_view_price_ngn is null or result_view_price_ngn between 0 and 1000000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'mc_research_pdf_price_nonnegative') then
    alter table public.mc_research_projects
      add constraint mc_research_pdf_price_nonnegative
      check (result_pdf_price_ngn is null or result_pdf_price_ngn between 0 and 1000000);
  end if;
end $$;
