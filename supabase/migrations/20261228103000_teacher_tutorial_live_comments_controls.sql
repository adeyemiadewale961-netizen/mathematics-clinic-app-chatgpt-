alter table public.mc_teacher_tutorial_sessions
  add column if not exists comments_mode text not null default 'hidden';
alter table public.mc_teacher_tutorial_sessions
  drop constraint if exists mc_teacher_tutorial_sessions_comments_mode_check;
alter table public.mc_teacher_tutorial_sessions
  add constraint mc_teacher_tutorial_sessions_comments_mode_check
  check (comments_mode in ('open','read_only','hidden'));

create table if not exists public.mc_teacher_tutorial_comments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.mc_teacher_tutorial_sessions(id) on delete cascade,
  author_user_id uuid not null references auth.users(id) on delete cascade,
  author_display_name text not null,
  body text not null check (char_length(body) between 1 and 1200),
  created_at timestamptz not null default now()
);
create index if not exists mc_teacher_tutorial_comments_session_created_idx
  on public.mc_teacher_tutorial_comments(session_id, created_at asc);
alter table public.mc_teacher_tutorial_comments enable row level security;
revoke all on public.mc_teacher_tutorial_comments from anon, authenticated;
grant all on public.mc_teacher_tutorial_comments to service_role;
