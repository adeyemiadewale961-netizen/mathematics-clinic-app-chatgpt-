-- Shared Question Bank links for lesson units and competition stages.
-- Question answer keys remain in their existing private tables.

create table if not exists public.mc_lesson_unit_questions (
  id uuid primary key default gen_random_uuid(),
  lesson_unit_id uuid not null references public.mc_lesson_units(id) on delete cascade,
  question_id uuid not null references public.mc_question_bank(id) on delete restrict,
  sort_order integer not null default 0 check (sort_order >= 0),
  is_classwork boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (lesson_unit_id, question_id)
);

create index if not exists mc_lesson_unit_questions_question_idx
  on public.mc_lesson_unit_questions(question_id);
create index if not exists mc_lesson_unit_questions_order_idx
  on public.mc_lesson_unit_questions(lesson_unit_id, sort_order);

alter table public.mc_lesson_unit_questions enable row level security;
grant select, insert, update, delete on public.mc_lesson_unit_questions to authenticated;

drop policy if exists "Published lesson questions are readable" on public.mc_lesson_unit_questions;
create policy "Published lesson questions are readable"
on public.mc_lesson_unit_questions for select to authenticated
using (
  exists (
    select 1 from public.mc_lesson_units u
    join public.mc_lesson_topics t on t.id = u.topic_id
    where u.id = lesson_unit_id and u.is_published and t.is_published
  )
  or exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'director')
  or exists (select 1 from public.mc_lesson_video_managers m where m.user_id = (select auth.uid()))
);

drop policy if exists "Lesson managers manage lesson question links" on public.mc_lesson_unit_questions;
create policy "Lesson managers manage lesson question links"
on public.mc_lesson_unit_questions for all to authenticated
using (
  exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'director')
  or exists (select 1 from public.mc_lesson_video_managers m where m.user_id = (select auth.uid()))
)
with check (
  exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'director')
  or exists (select 1 from public.mc_lesson_video_managers m where m.user_id = (select auth.uid()))
);

create table if not exists public.mc_competition_stage_questions (
  id uuid primary key default gen_random_uuid(),
  stage_id uuid not null references public.mc_competition_stages(id) on delete cascade,
  question_id uuid not null references public.mc_question_bank(id) on delete restrict,
  sort_order integer not null default 0 check (sort_order >= 0),
  selected_topic text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (stage_id, question_id),
  unique (stage_id, sort_order)
);

create index if not exists mc_competition_stage_questions_question_idx
  on public.mc_competition_stage_questions(question_id);

alter table public.mc_competition_stage_questions enable row level security;
grant select, insert, update, delete on public.mc_competition_stage_questions to authenticated;

drop policy if exists "Competition participants read stage questions" on public.mc_competition_stage_questions;
create policy "Competition participants read stage questions"
on public.mc_competition_stage_questions for select to authenticated
using (
  exists (
    select 1 from public.mc_competition_stages s
    join public.mc_competitions c on c.id = s.competition_id
    where s.id = stage_id
      and (
        c.created_by = (select auth.uid())
        or exists (
          select 1 from public.mc_competition_entries e
          where e.competition_id = c.id and e.user_id = (select auth.uid())
        )
        or exists (
          select 1 from public.user_roles r
          where r.user_id = (select auth.uid()) and r.role = 'director'
        )
      )
  )
);

drop policy if exists "Competition host manages stage questions" on public.mc_competition_stage_questions;
create policy "Competition host manages stage questions"
on public.mc_competition_stage_questions for all to authenticated
using (
  exists (
    select 1 from public.mc_competition_stages s
    join public.mc_competitions c on c.id = s.competition_id
    where s.id = stage_id and (
      c.created_by = (select auth.uid())
      or exists (
        select 1 from public.user_roles r
        where r.user_id = (select auth.uid()) and r.role = 'director'
      )
    )
  )
)
with check (
  exists (
    select 1 from public.mc_competition_stages s
    join public.mc_competitions c on c.id = s.competition_id
    where s.id = stage_id and (
      c.created_by = (select auth.uid())
      or exists (
        select 1 from public.user_roles r
        where r.user_id = (select auth.uid()) and r.role = 'director'
      )
    )
  )
);

comment on table public.mc_lesson_unit_questions is
  'Links approved Question Bank items to a lesson unit; classwork links are free to view while solutions retain their separate coin controls.';
comment on table public.mc_competition_stage_questions is
  'Selects Question Bank items for a competition stage without exposing private answer keys.';
