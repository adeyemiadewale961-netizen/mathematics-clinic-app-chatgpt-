create table if not exists public.mc_teacher_tutorial_parent_consents (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.mc_teacher_tutorial_sessions(id) on delete cascade,
  student_user_id uuid not null references auth.users(id) on delete restrict,
  parent_user_id uuid not null references auth.users(id) on delete restrict,
  disclaimer_version text not null,
  accepted_at timestamptz not null default now(),
  unique(session_id,student_user_id,parent_user_id)
);
create index if not exists mc_tutorial_parent_consents_session_idx
  on public.mc_teacher_tutorial_parent_consents(session_id,student_user_id);
alter table public.mc_teacher_tutorial_parent_consents enable row level security;
revoke all on public.mc_teacher_tutorial_parent_consents from public,anon,authenticated;
grant select,insert,update on public.mc_teacher_tutorial_parent_consents to service_role;
