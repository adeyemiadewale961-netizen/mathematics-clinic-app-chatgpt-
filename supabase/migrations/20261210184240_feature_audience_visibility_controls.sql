create table if not exists public.mc_feature_audience_settings (
  feature_key text not null check (feature_key ~ '^[a-z][a-z0-9._-]{1,79}$'),
  audience text not null check (audience in ('student','teacher','parent')),
  enabled boolean not null default true,
  updated_by uuid null references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (feature_key, audience)
);
alter table public.mc_feature_audience_settings enable row level security;
drop policy if exists "Authenticated users can read audience feature settings" on public.mc_feature_audience_settings;
create policy "Authenticated users can read audience feature settings"
  on public.mc_feature_audience_settings for select to authenticated using (true);
revoke all on public.mc_feature_audience_settings from anon, authenticated;
grant select on public.mc_feature_audience_settings to authenticated;
grant all on public.mc_feature_audience_settings to service_role;
