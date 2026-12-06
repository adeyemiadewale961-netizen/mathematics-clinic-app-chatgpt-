-- Global app controls, full birth-date storage, and admin-managed message content.
-- Rewards are intentionally hidden until the Director enables them.
alter table public.mc_clinic_accounts
  add column if not exists birth_day smallint,
  add column if not exists birth_month smallint;
alter table public.user_profiles
  add column if not exists birth_day smallint,
  add column if not exists birth_month smallint;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.mc_clinic_accounts'::regclass and conname='mc_clinic_accounts_birth_day_check') then
    alter table public.mc_clinic_accounts add constraint mc_clinic_accounts_birth_day_check check (birth_day is null or birth_day between 1 and 31);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.mc_clinic_accounts'::regclass and conname='mc_clinic_accounts_birth_month_check') then
    alter table public.mc_clinic_accounts add constraint mc_clinic_accounts_birth_month_check check (birth_month is null or birth_month between 1 and 12);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.user_profiles'::regclass and conname='user_profiles_birth_day_check') then
    alter table public.user_profiles add constraint user_profiles_birth_day_check check (birth_day is null or birth_day between 1 and 31);
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.user_profiles'::regclass and conname='user_profiles_birth_month_check') then
    alter table public.user_profiles add constraint user_profiles_birth_month_check check (birth_month is null or birth_month between 1 and 12);
  end if;
end $$;

create table if not exists public.mc_app_settings (
  id boolean primary key default true check (id),
  international_registration_enabled boolean not null default true,
  competition_rewards_enabled boolean not null default false,
  motivation_strip_enabled boolean not null default true,
  home_advert_strip_enabled boolean not null default true,
  group_meetings_enabled boolean not null default false,
  voice_changer_enabled boolean not null default false,
  support_payments_enabled boolean not null default true,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.mc_app_settings(id) values (true) on conflict (id) do nothing;
alter table public.mc_app_settings enable row level security;
revoke all on public.mc_app_settings from public, anon;
grant select on public.mc_app_settings to authenticated;
drop policy if exists mc_app_settings_read_signed_in on public.mc_app_settings;
create policy mc_app_settings_read_signed_in on public.mc_app_settings for select to authenticated using (true);
drop policy if exists mc_app_settings_director_update on public.mc_app_settings;
create policy mc_app_settings_director_update on public.mc_app_settings for update to authenticated using (public.mc_current_user_has_role(array['director'])) with check (public.mc_current_user_has_role(array['director']));
revoke insert, delete on public.mc_app_settings from authenticated;

create table if not exists public.mc_motivational_messages (
  id uuid primary key default gen_random_uuid(),
  message text not null check (length(btrim(message)) between 3 and 500),
  active boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index if not exists mc_motivational_messages_active_idx on public.mc_motivational_messages(active, starts_at, ends_at);
alter table public.mc_motivational_messages enable row level security;
revoke all on public.mc_motivational_messages from public, anon;
grant select on public.mc_motivational_messages to authenticated;
drop policy if exists mc_motivation_read_current on public.mc_motivational_messages;
create policy mc_motivation_read_current on public.mc_motivational_messages for select to authenticated using (active and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()));
drop policy if exists mc_motivation_director_manage on public.mc_motivational_messages;
create policy mc_motivation_director_manage on public.mc_motivational_messages for all to authenticated using (public.mc_current_user_has_role(array['director'])) with check (public.mc_current_user_has_role(array['director']));

create table if not exists public.mc_birthday_messages (
  id uuid primary key default gen_random_uuid(),
  message text not null check (length(btrim(message)) between 10 and 1000),
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.mc_birthday_messages enable row level security;
revoke all on public.mc_birthday_messages from public, anon;
grant select on public.mc_birthday_messages to authenticated;
drop policy if exists mc_birthday_messages_read_active on public.mc_birthday_messages;
create policy mc_birthday_messages_read_active on public.mc_birthday_messages for select to authenticated using (active);
drop policy if exists mc_birthday_messages_director_manage on public.mc_birthday_messages;
create policy mc_birthday_messages_director_manage on public.mc_birthday_messages for all to authenticated using (public.mc_current_user_has_role(array['director'])) with check (public.mc_current_user_has_role(array['director']));
