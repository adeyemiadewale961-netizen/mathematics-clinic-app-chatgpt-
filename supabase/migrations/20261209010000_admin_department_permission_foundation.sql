-- Department-scoped Admin Desk authorization foundation.
-- Grants are additive and default-deny. Existing legacy controls are not migrated
-- automatically; UI/API integrations must call mc_has_department_permission.

create table if not exists public.mc_admin_departments (
  department_key text primary key,
  display_name text not null,
  description text not null,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint mc_admin_departments_key_format check (department_key ~ '^[a-z][a-z0-9_]{1,47}$')
);

create table if not exists public.mc_admin_permission_catalog (
  permission_key text primary key,
  department_key text not null references public.mc_admin_departments(department_key),
  display_name text not null,
  description text not null,
  sensitive boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint mc_admin_permission_key_format check (permission_key ~ '^[a-z][a-z0-9_.]{1,95}$')
);

create table if not exists public.mc_admin_permission_grants (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  permission_key text not null references public.mc_admin_permission_catalog(permission_key),
  granted_by uuid not null references auth.users(id),
  granted_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id),
  revoked_at timestamptz,
  grant_note text,
  constraint mc_admin_permission_grant_state check (
    (revoked_at is null and revoked_by is null) or
    (revoked_at is not null and revoked_by is not null)
  )
);

create unique index if not exists mc_admin_permission_grants_one_active
  on public.mc_admin_permission_grants(user_id, permission_key)
  where revoked_at is null;

create index if not exists mc_admin_permission_grants_user_active
  on public.mc_admin_permission_grants(user_id, permission_key)
  where revoked_at is null;

alter table public.mc_admin_departments enable row level security;
alter table public.mc_admin_permission_catalog enable row level security;
alter table public.mc_admin_permission_grants enable row level security;

-- No direct client writes. Authenticated users may read the catalog; only
-- server-side service-role workflows should read/manage grants.
revoke all on public.mc_admin_departments from anon, authenticated;
revoke all on public.mc_admin_permission_catalog from anon, authenticated;
revoke all on public.mc_admin_permission_grants from anon, authenticated;
grant select on public.mc_admin_departments, public.mc_admin_permission_catalog to authenticated;

create or replace function public.mc_has_department_permission(
  p_user_id uuid,
  p_permission_key text
) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.mc_admin_permission_grants g
    join public.mc_admin_permission_catalog c
      on c.permission_key = g.permission_key and c.active
    join public.mc_admin_departments d
      on d.department_key = c.department_key and d.active
    where g.user_id = p_user_id
      and g.permission_key = p_permission_key
      and g.revoked_at is null
  );
$$;

revoke all on function public.mc_has_department_permission(uuid, text) from public, anon;
grant execute on function public.mc_has_department_permission(uuid, text) to authenticated, service_role;

-- Seed the department structure only. Permission keys are intentionally added
-- alongside each concrete backend action in subsequent implementation commits.
insert into public.mc_admin_departments(department_key, display_name, description, sort_order)
values
 ('people_accounts','People & Accounts','Staff appointments, account support, and directory oversight.',10),
 ('learning_content','Learning & Content','Lessons, YouTube links, and question-bank workflow.',20),
 ('competitions','Competitions','Competition configuration, stages, and moderation.',30),
 ('communications','Communications','Chat, notices, and learner-facing announcements.',40),
 ('finance','Finance','Coin controls, gifts, payments, and financial review.',50),
 ('advert_media','Advertising & Media','Advert submissions, media review, and publishing controls.',60),
 ('operations_security','Operations & Security','Service controls, access review, and audit oversight.',70)
on conflict (department_key) do update
set display_name = excluded.display_name,
    description = excluded.description,
    sort_order = excluded.sort_order;
