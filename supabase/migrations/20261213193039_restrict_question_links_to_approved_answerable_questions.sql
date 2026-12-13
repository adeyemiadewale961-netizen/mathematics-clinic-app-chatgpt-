drop policy if exists "Lesson managers insert lesson question links" on public.mc_lesson_unit_questions;
create policy "Lesson managers insert lesson question links"
on public.mc_lesson_unit_questions for insert to authenticated
with check (
  (
    exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'director')
    or exists (select 1 from public.mc_lesson_video_managers m where m.user_id = (select auth.uid()))
  )
  and exists (
    select 1 from public.mc_question_bank q
    where q.id = public.mc_lesson_unit_questions.question_id and q.status = 'approved'
  )
);

drop policy if exists "Lesson managers update lesson question links" on public.mc_lesson_unit_questions;
create policy "Lesson managers update lesson question links"
on public.mc_lesson_unit_questions for update to authenticated
using (
  exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'director')
  or exists (select 1 from public.mc_lesson_video_managers m where m.user_id = (select auth.uid()))
)
with check (
  (
    exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'director')
    or exists (select 1 from public.mc_lesson_video_managers m where m.user_id = (select auth.uid()))
  )
  and exists (
    select 1 from public.mc_question_bank q
    where q.id = public.mc_lesson_unit_questions.question_id and q.status = 'approved'
  )
);

drop policy if exists "Competition host inserts stage questions" on public.mc_competition_stage_questions;
create policy "Competition host inserts stage questions"
on public.mc_competition_stage_questions for insert to authenticated
with check (
  exists (
    select 1 from public.mc_competition_stages s
    join public.mc_competitions c on c.id = s.competition_id
    where s.id = public.mc_competition_stage_questions.stage_id and (
      c.created_by = (select auth.uid())
      or exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'director')
    )
  )
  and exists (
    select 1 from public.mc_question_bank q
    where q.id = public.mc_competition_stage_questions.question_id and q.status = 'approved'
  )
  and exists (
    select 1 from public.mc_question_answers a
    where a.question_id = public.mc_competition_stage_questions.question_id
  )
);

drop policy if exists "Competition host updates stage questions" on public.mc_competition_stage_questions;
create policy "Competition host updates stage questions"
on public.mc_competition_stage_questions for update to authenticated
using (
  exists (
    select 1 from public.mc_competition_stages s
    join public.mc_competitions c on c.id = s.competition_id
    where s.id = public.mc_competition_stage_questions.stage_id and (
      c.created_by = (select auth.uid())
      or exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'director')
    )
  )
)
with check (
  exists (
    select 1 from public.mc_competition_stages s
    join public.mc_competitions c on c.id = s.competition_id
    where s.id = public.mc_competition_stage_questions.stage_id and (
      c.created_by = (select auth.uid())
      or exists (select 1 from public.user_roles r where r.user_id = (select auth.uid()) and r.role = 'director')
    )
  )
  and exists (
    select 1 from public.mc_question_bank q
    where q.id = public.mc_competition_stage_questions.question_id and q.status = 'approved'
  )
  and exists (
    select 1 from public.mc_question_answers a
    where a.question_id = public.mc_competition_stage_questions.question_id
  )
);
create index if not exists mc_lesson_unit_questions_created_by_idx on public.mc_lesson_unit_questions(created_by);
create index if not exists mc_competition_stage_questions_created_by_idx on public.mc_competition_stage_questions(created_by);
create index if not exists mc_local_competition_attempts_competition_idx on public.mc_local_competition_attempts(competition_id);
