create table if not exists public.mc_studio_feature_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default true,
  teacher_access_enabled boolean not null default true,
  teacher_pro_only boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.mc_studio_feature_settings(singleton,enabled,teacher_access_enabled,teacher_pro_only)
values(true,true,true,false)
on conflict(singleton) do nothing;
alter table public.mc_studio_feature_settings enable row level security;
drop policy if exists mc_studio_feature_settings_read on public.mc_studio_feature_settings;
create policy mc_studio_feature_settings_read on public.mc_studio_feature_settings
for select to authenticated using (auth.uid() is not null);
drop policy if exists mc_studio_feature_settings_director_update on public.mc_studio_feature_settings;
create policy mc_studio_feature_settings_director_update on public.mc_studio_feature_settings
for update to authenticated
using (exists (select 1 from public.user_roles r where r.user_id=auth.uid() and r.role='director' and r.branch_id is null))
with check (exists (select 1 from public.user_roles r where r.user_id=auth.uid() and r.role='director' and r.branch_id is null));
grant select, update on public.mc_studio_feature_settings to authenticated;
revoke all on public.mc_studio_feature_settings from anon;
