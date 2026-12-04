-- Mathematics Clinic question bank: secure drafts, approval, hidden solutions and paid access.
-- REVIEW ONLY: do not apply to the live Supabase project without separate approval.
-- Client writes are staff-only. Student solution access requires an explicit server-issued grant.

create or replace function public.mc_is_bank_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles r
    where r.user_id = (select auth.uid())
      and r.role in ('director', 'lead', 'admin')
  );
$$;

revoke all on function public.mc_is_bank_staff() from public, anon;
grant execute on function public.mc_is_bank_staff() to authenticated;

create or replace function public.mc_is_global_director()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles r
    where r.user_id = (select auth.uid())
      and r.role = 'director'
      and r.branch_id is null
  );$
$$;
revoke all on function public.mc_is_global_director() from public, anon;
grant execute on function public.mc_is_global_director() to authenticated;

create table if not exists public.mc_question_bank (
  id uuid primary key default gen_random_uuid(),
  question_code text unique,
  level smallint not null check (level between 1 and 3),
  topic text not null,
  subtopic text,
  prompt text not null check (length(btrim(prompt)) > 0),
  options jsonb not null default '[]'::jsonb
    check (case when jsonb_typeof(options) = 'array' then jsonb_array_length(options) between 0 and 5 else false end),
  correct_answer text check (correct_answer is null or correct_answer in ('A','B','C','D','E')),
  exam_type text,
  exam_year text,
  difficulty text check (difficulty is null or difficulty in ('easy','medium','hard')),
  source_kind text not null default 'manual' check (source_kind in ('manual','single_scan','multi_scan','import')),
  status text not null default 'draft' check (status in ('draft','pending_review','approved','rejected','archived')),
  created_by uuid not null references auth.users(id),
  updated_by uuid references auth.users(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mc_question_approved_has_answer check (
    status <> 'approved' or (correct_answer is not null and jsonb_array_length(options) >= 2 and position(correct_answer in 'ABCDE') <= jsonb_array_length(options))
  )
);

create index if not exists mc_question_bank_status_idx on public.mc_question_bank(status, level, topic);
create index if not exists mc_question_bank_exam_idx on public.mc_question_bank(exam_type, exam_year);

create table if not exists public.mc_question_solutions (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null unique references public.mc_question_bank(id) on delete cascade,
  written_solution text not null default '',
  status text not null default 'draft' check (status in ('draft','pending_review','approved','rejected')),
  created_by uuid not null references auth.users(id),
  updated_by uuid references auth.users(id),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mc_video_solutions (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.mc_question_bank(id) on delete cascade,
  title text not null,
  video_url text not null,
  coin_cost integer not null default 0 check (coin_cost >= 0),
  is_available boolean not null default false,
  created_by uuid not null references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (question_id, video_url)
);

-- A grant is written only by trusted server code after verifying payment.
-- access_kind is either the approved written solution or a specific video solution.
create table if not exists public.mc_solution_access_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null references public.mc_question_bank(id) on delete cascade,
  access_kind text not null check (access_kind in ('written','video')),
  video_solution_id uuid references public.mc_video_solutions(id) on delete cascade,
  coin_cost integer not null check (coin_cost >= 0),
  granted_at timestamptz not null default now(),
  unique (user_id, question_id, access_kind, video_solution_id),
  constraint mc_video_grant_requires_video check (
    (access_kind = 'video' and video_solution_id is not null)
    or (access_kind = 'written' and video_solution_id is null)
  )
);

create index if not exists mc_solution_grants_user_question_idx
  on public.mc_solution_access_grants(user_id, question_id);

create table if not exists public.mc_question_bank_settings (
  id boolean primary key default true check (id),
  written_solutions_released boolean not null default false,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.mc_question_bank_settings (id, written_solutions_released)
values (true, false)
on conflict (id) do nothing;

create table if not exists public.mc_question_review_audit (
  id bigint generated always as identity primary key,
  question_id uuid references public.mc_question_bank(id) on delete set null,
  solution_id uuid references public.mc_question_solutions(id) on delete set null,
  actor_id uuid not null references auth.users(id),
  action text not null check (action in ('question_draft_saved','question_submitted','question_approved','question_rejected','solution_draft_saved','solution_submitted','solution_approved','solution_rejected','video_solution_changed','written_release_changed')),
  note text,
  created_at timestamptz not null default now()
);

create or replace function public.mc_can_read_written_solution(p_question_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.mc_is_bank_staff()
    or (
      (select auth.uid()) is not null
      and exists (
        select 1
        from public.mc_question_bank q
        join public.mc_question_solutions s on s.question_id = q.id
        join public.mc_question_bank_settings cfg on cfg.id = true
        join public.mc_solution_access_grants g
          on g.user_id = (select auth.uid())
         and g.question_id = q.id
         and g.access_kind = 'written'
         and g.video_solution_id is null
        where q.id = p_question_id
          and q.status = 'approved'
          and s.status = 'approved'
          and cfg.written_solutions_released = true
      )
    );
$$;

create or replace function public.mc_can_read_video_solution(p_video_solution_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.mc_is_bank_staff()
    or (
      (select auth.uid()) is not null
      and exists (
        select 1
        from public.mc_video_solutions v
        join public.mc_question_bank q on q.id = v.question_id
        join public.mc_solution_access_grants g
          on g.user_id = (select auth.uid())
         and g.question_id = q.id
         and g.access_kind = 'video'
         and g.video_solution_id = v.id
        where v.id = p_video_solution_id
          and v.is_available = true
          and q.status = 'approved'
      )
    );
$$;

revoke all on function public.mc_can_read_written_solution(uuid) from public, anon;
revoke all on function public.mc_can_read_video_solution(uuid) from public, anon;
grant execute on function public.mc_can_read_written_solution(uuid) to authenticated;
grant execute on function public.mc_can_read_video_solution(uuid) to authenticated;

alter table public.mc_question_bank enable row level security;
alter table public.mc_question_solutions enable row level security;
alter table public.mc_video_solutions enable row level security;
alter table public.mc_solution_access_grants enable row level security;
alter table public.mc_question_bank_settings enable row level security;
alter table public.mc_question_review_audit enable row level security;

drop policy if exists mc_questions_student_or_staff_read on public.mc_question_bank;
create policy mc_questions_student_or_staff_read on public.mc_question_bank
for select to authenticated
using (status = 'approved' or public.mc_is_bank_staff());

drop policy if exists mc_questions_staff_insert on public.mc_question_bank;
create policy mc_questions_staff_insert on public.mc_question_bank
for insert to authenticated with check (public.mc_is_bank_staff() and created_by = (select auth.uid()));

drop policy if exists mc_questions_staff_update on public.mc_question_bank;
create policy mc_questions_staff_update on public.mc_question_bank
for update to authenticated
using (public.mc_is_bank_staff())
with check (public.mc_is_bank_staff());

drop policy if exists mc_solutions_staff_manage on public.mc_question_solutions;
drop policy if exists mc_solutions_staff_insert on public.mc_question_solutions;
create policy mc_solutions_staff_insert on public.mc_question_solutions
for insert to authenticated
with check (public.mc_is_bank_staff() and created_by = (select auth.uid()));
drop policy if exists mc_solutions_staff_update on public.mc_question_solutions;
create policy mc_solutions_staff_update on public.mc_question_solutions
for update to authenticated
using (public.mc_is_bank_staff())
with check (public.mc_is_bank_staff());

drop policy if exists mc_solutions_authorized_read on public.mc_question_solutions;
create policy mc_solutions_authorized_read on public.mc_question_solutions
for select to authenticated
using (public.mc_can_read_written_solution(question_id));

drop policy if exists mc_video_solutions_staff_manage on public.mc_video_solutions;
drop policy if exists mc_video_solutions_staff_insert on public.mc_video_solutions;
create policy mc_video_solutions_staff_insert on public.mc_video_solutions
for insert to authenticated
with check (public.mc_is_bank_staff() and created_by = (select auth.uid()));
drop policy if exists mc_video_solutions_staff_update on public.mc_video_solutions;
create policy mc_video_solutions_staff_update on public.mc_video_solutions
for update to authenticated
using (public.mc_is_bank_staff())
with check (public.mc_is_bank_staff());

drop policy if exists mc_video_solutions_paid_read on public.mc_video_solutions;
create policy mc_video_solutions_paid_read on public.mc_video_solutions
for select to authenticated
using (public.mc_can_read_video_solution(id));

drop policy if exists mc_solution_grants_own_read on public.mc_solution_access_grants;
create policy mc_solution_grants_own_read on public.mc_solution_access_grants
for select to authenticated
using (user_id = (select auth.uid()) or public.mc_is_bank_staff());

-- No client insert/update/delete policy for access grants: payment verification must
-- happen in a trusted Edge Function using the service-role key.
drop policy if exists mc_bank_settings_staff_read on public.mc_question_bank_settings;
create policy mc_bank_settings_staff_read on public.mc_question_bank_settings
for select to authenticated using (public.mc_is_bank_staff());

drop policy if exists mc_bank_settings_staff_update on public.mc_question_bank_settings;
create policy mc_bank_settings_staff_update on public.mc_question_bank_settings
for update to authenticated
using (public.mc_is_global_director())
with check (public.mc_is_global_director());

drop policy if exists mc_bank_audit_staff_read on public.mc_question_review_audit;
create policy mc_bank_audit_staff_read on public.mc_question_review_audit
for select to authenticated using (public.mc_is_bank_staff());

-- Audit writes and grants are deliberately server-only.
revoke all on public.mc_question_review_audit from anon, authenticated;
grant select on public.mc_question_review_audit to authenticated;
revoke all on public.mc_solution_access_grants from anon, authenticated;
grant select on public.mc_solution_access_grants to authenticated;
revoke all on public.mc_question_bank_settings from anon;
grant select, update on public.mc_question_bank_settings to authenticated;
revoke all on public.mc_question_bank from anon;
grant select, insert, update on public.mc_question_bank to authenticated;
revoke all on public.mc_question_solutions from anon;
grant select, insert, update on public.mc_question_solutions to authenticated;
revoke all on public.mc_video_solutions from anon;
grant select, insert, update on public.mc_video_solutions to authenticated;

-- updated_at triggers are installed explicitly for each bank table.
drop trigger if exists mc_questions_set_updated_at on public.mc_question_bank;
create trigger mc_questions_set_updated_at before update on public.mc_question_bank
for each row execute function public.set_updated_at();

drop trigger if exists mc_solutions_set_updated_at on public.mc_question_solutions;
create trigger mc_solutions_set_updated_at before update on public.mc_question_solutions
for each row execute function public.set_updated_at();

drop trigger if exists mc_videos_set_updated_at on public.mc_video_solutions;
create trigger mc_videos_set_updated_at before update on public.mc_video_solutions
for each row execute function public.set_updated_at();

drop trigger if exists mc_bank_settings_set_updated_at on public.mc_question_bank_settings;
create trigger mc_bank_settings_set_updated_at before update on public.mc_question_bank_settings
for each row execute function public.set_updated_at();
