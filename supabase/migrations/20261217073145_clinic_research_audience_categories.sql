alter table public.mc_research_settings
  add column if not exists audience_categories jsonb not null default '[]'::jsonb;

comment on column public.mc_research_settings.audience_categories is
  'Director-managed reusable research audience presets; each entry stores a label and audience filter values.';
