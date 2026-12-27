create table if not exists public.mc_teacher_tutorial_live_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  default_currency text not null default 'NGN' references public.mc_currency_catalog(currency_code),
  disclaimer_version text not null default '2026-12-27-v1',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.mc_teacher_tutorial_live_settings(singleton,enabled,default_currency)
values(true,false,'NGN') on conflict(singleton) do nothing;
alter table public.mc_teacher_tutorial_live_settings enable row level security;
revoke all on public.mc_teacher_tutorial_live_settings from public,anon,authenticated;
grant select,insert,update on public.mc_teacher_tutorial_live_settings to service_role;
