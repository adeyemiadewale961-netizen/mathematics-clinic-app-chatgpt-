-- Configurable teacher tutorial eligibility and Director-approved overrides.
-- The default threshold is three fully completed teacher competitions; Director can edit it.
alter table public.mc_teacher_profiles
  add column if not exists solve_difficult_questions_opt_in boolean not null default false;

create table if not exists public.mc_teacher_tutorial_access_settings (
  singleton boolean primary key default true check(singleton),
  minimum_completed_competitions integer not null default 3 check(minimum_completed_competitions between 1 and 1000),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.mc_teacher_tutorial_access_settings(singleton,minimum_completed_competitions)
values(true,3) on conflict(singleton) do nothing;
alter table public.mc_teacher_tutorial_access_settings enable row level security;
revoke all on public.mc_teacher_tutorial_access_settings from anon,authenticated;

create table if not exists public.mc_teacher_tutorial_access_requests (
  id uuid primary key default gen_random_uuid(),
  teacher_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  completed_competitions integer not null default 0,
  solve_difficult_questions_opt_in boolean not null default false,
  teacher_note text not null default '',
  director_note text,
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id),
  payment_confirmed boolean not null default false
);
create index if not exists mc_teacher_tutorial_access_requests_teacher_idx
  on public.mc_teacher_tutorial_access_requests(teacher_user_id,requested_at desc);
alter table public.mc_teacher_tutorial_access_requests enable row level security;
revoke all on public.mc_teacher_tutorial_access_requests from anon,authenticated;

create table if not exists public.mc_teacher_tutorial_access_overrides (
  teacher_user_id uuid primary key references auth.users(id) on delete cascade,
  granted_by uuid not null references auth.users(id),
  payment_confirmed boolean not null default false,
  director_note text not null default '',
  granted_at timestamptz not null default now(),
  active boolean not null default true
);
alter table public.mc_teacher_tutorial_access_overrides enable row level security;
revoke all on public.mc_teacher_tutorial_access_overrides from anon,authenticated;
comment on table public.mc_teacher_tutorial_access_overrides is
'Director-only tutorial access bypass. Grant only after confirming required payment and other checks.';
