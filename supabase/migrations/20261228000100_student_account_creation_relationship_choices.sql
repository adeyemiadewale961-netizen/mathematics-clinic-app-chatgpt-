create table if not exists public.mc_student_account_creation_records (
  id uuid primary key default gen_random_uuid(),
  student_clinic_id text not null unique references public.mc_clinic_accounts(clinic_id) on delete restrict,
  created_by_user_id uuid not null references auth.users(id) on delete restrict,
  created_by_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  creator_role text not null check (creator_role in ('parent','teacher')),
  is_own_child boolean,
  is_under_teaching boolean,
  link_to_creator boolean not null,
  created_at timestamptz not null default now(),
  constraint mc_student_creation_role_choice_check check (
    (creator_role='parent' and is_own_child is not null and is_under_teaching is null)
    or (creator_role='teacher' and is_own_child is null and is_under_teaching is not null)
  )
);
alter table public.mc_student_account_creation_records enable row level security;
revoke all on public.mc_student_account_creation_records from public, anon, authenticated;
grant all on public.mc_student_account_creation_records to service_role;
create index if not exists mc_student_creation_creator_idx on public.mc_student_account_creation_records(created_by_clinic_id,created_at desc);