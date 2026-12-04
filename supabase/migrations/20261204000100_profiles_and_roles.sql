-- Mathematics Clinic: first Supabase-native identity and authorization foundation.
-- Apply only after reviewing this migration against the live project.
-- Supabase Auth manages identity; this schema stores app-specific profile/role data.

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  phone text,
  country text,
  state text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('director', 'lead', 'admin', 'teacher', 'student', 'parent')),
  branch_id uuid,
  assigned_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  -- Treat NULL branch_id values as equal so a global role cannot be duplicated.
  unique nulls not distinct (user_id, role, branch_id)
);

create index if not exists user_roles_user_id_idx on public.user_roles(user_id);
create index if not exists user_roles_branch_id_idx on public.user_roles(branch_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists user_profiles_set_updated_at on public.user_profiles;
create trigger user_profiles_set_updated_at
before update on public.user_profiles
for each row execute function public.set_updated_at();

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (user_id, display_name, avatar_url)
  values (
    new.id,
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'avatar_url', '')
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute function public.handle_new_auth_user();

alter table public.user_profiles enable row level security;
alter table public.user_roles enable row level security;

drop policy if exists "profile_select_self" on public.user_profiles;
create policy "profile_select_self"
on public.user_profiles for select
to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "profile_insert_self" on public.user_profiles;
create policy "profile_insert_self"
on public.user_profiles for insert
to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists "profile_update_self" on public.user_profiles;
create policy "profile_update_self"
on public.user_profiles for update
to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "roles_select_self" on public.user_roles;
create policy "roles_select_self"
on public.user_roles for select
to authenticated
using (user_id = (select auth.uid()));

-- No INSERT/UPDATE/DELETE policy is granted to authenticated users on user_roles.
-- Trusted Edge Functions must validate Director authority and audit every role change.

revoke all on public.user_profiles from anon;
revoke all on public.user_roles from anon;
grant select, insert, update on public.user_profiles to authenticated;
grant select on public.user_roles to authenticated;
