create table if not exists public.mc_local_competition_attempts (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.mc_competitions(id) on delete cascade,
  stage_id uuid not null references public.mc_competition_stages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  question_ids uuid[] not null,
  responses jsonb not null default '{}'::jsonb,
  score integer not null default 0 check (score >= 0),
  status text not null default 'in_progress' check (status in ('in_progress','completed','expired')),
  started_at timestamptz not null default now(),
  deadline_at timestamptz,
  completed_at timestamptz,
  unique(stage_id,user_id),
  check (jsonb_typeof(responses) = 'object')
);
create index if not exists mc_local_competition_attempts_user_idx
  on public.mc_local_competition_attempts(user_id,started_at desc);
alter table public.mc_local_competition_attempts enable row level security;
grant select on public.mc_local_competition_attempts to authenticated;
drop policy if exists "Learners read only their local competition attempts" on public.mc_local_competition_attempts;
create policy "Learners read only their local competition attempts"
on public.mc_local_competition_attempts for select to authenticated
using (user_id = (select auth.uid()));
comment on table public.mc_local_competition_attempts is
  'Server-graded local friend competition papers. Correct answers remain private in mc_question_answers.';
