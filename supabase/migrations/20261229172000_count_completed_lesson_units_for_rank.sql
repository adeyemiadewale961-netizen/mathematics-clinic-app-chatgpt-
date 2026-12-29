-- Keep the first answer for each formula question, including wrong answers.
-- This prevents retrying the same question until the answer is guessed correctly.
alter table public.mc_student_formula_practice_correct_answers rename to mc_student_formula_practice_answers;
alter table public.mc_student_formula_practice_answers
  add column chosen_index smallint check (chosen_index between 0 and 3),
  add column is_correct boolean not null default true;
-- Server-owned student rank milestones and secure formula-practice scoring.
create table if not exists public.mc_student_formula_practice_correct_answers (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id text not null,
  topic text not null,
  answered_at timestamptz not null default now(),
  primary key (user_id, question_id)
);
alter table public.mc_student_formula_practice_correct_answers enable row level security;
revoke all on public.mc_student_formula_practice_correct_answers from public, anon, authenticated;
grant all on public.mc_student_formula_practice_correct_answers to service_role;
create index if not exists mc_student_formula_correct_user_idx
  on public.mc_student_formula_practice_correct_answers(user_id, answered_at desc);

create table if not exists public.mc_student_rank_achievements (
  user_id uuid not null references auth.users(id) on delete cascade,
  rank smallint not null check (rank between 2 and 5),
  achieved_at timestamptz not null default now(),
  evidence jsonb not null default '{}'::jsonb,
  primary key (user_id, rank)
);
alter table public.mc_student_rank_achievements enable row level security;
revoke all on public.mc_student_rank_achievements from public, anon, authenticated;
grant all on public.mc_student_rank_achievements to service_role;

create or replace function public.mc_student_rank_evidence(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_competitions integer := 0;
  v_best_week_lessons integer := 0;
  v_formula_correct integer := 0;
  v_best_week_tutorial_topics integer := 0;
  v_rank integer := 1;
  v_lesson_count integer := 0;
  v_tutorial_count integer := 0;
begin
  if p_user_id is null then
    raise exception 'A student account is required.' using errcode = '22023';
  end if;

  select count(distinct e.competition_id)::integer
    into v_competitions
  from public.mc_competition_entries e
  where e.user_id = p_user_id
    and coalesce(e.entry_status, '') not in ('disqualified','withdrawn','cancelled');

  select coalesce(max(lesson_count), 0)::integer
    into v_best_week_lessons
  from (
    select count(distinct coalesce(w.lesson_video_id::text, w.lesson_unit_id::text, w.youtube_video_id))::integer as lesson_count
    from public.mc_lesson_watch_sessions w
    where w.user_id = p_user_id
      and (
        w.completed_at is not null
        or (coalesce(w.video_duration_seconds, 0) > 0
            and w.watched_seconds >= w.video_duration_seconds)
      )
    group by date_trunc('week', w.started_at at time zone 'Africa/Lagos')
  ) weekly_lessons;

  select count(*)::integer
    into v_formula_correct
  from public.mc_student_formula_practice_answers a
  where a.user_id = p_user_id and a.is_correct;

  select coalesce(max(topic_count), 0)::integer
    into v_best_week_tutorial_topics
  from (
    select count(distinct nullif(btrim(s.topic), ''))::integer as topic_count
    from public.mc_tutorial_join_events e
    join public.mc_teacher_tutorial_sessions s on s.id = e.session_id
    where e.user_id = p_user_id
      and e.event_type = 'token_issued'
      and nullif(btrim(s.topic), '') is not null
    group by date_trunc('week', e.created_at at time zone 'Africa/Lagos')
  ) weekly_tutorials;

  if v_competitions > 0 then
    insert into public.mc_student_rank_achievements(user_id, rank, evidence)
    values (p_user_id, 2, jsonb_build_object('competition_participations', v_competitions))
    on conflict (user_id, rank) do nothing;
  end if;

  if exists (select 1 from public.mc_student_rank_achievements a where a.user_id=p_user_id and a.rank=2)
     and v_best_week_lessons >= 10 then
    insert into public.mc_student_rank_achievements(user_id, rank, evidence)
    values (p_user_id, 3, jsonb_build_object('best_week_completed_lessons', v_best_week_lessons))
    on conflict (user_id, rank) do nothing;
  end if;

  if exists (select 1 from public.mc_student_rank_achievements a where a.user_id=p_user_id and a.rank=3)
     and v_formula_correct >= 50 then
    insert into public.mc_student_rank_achievements(user_id, rank, evidence)
    values (p_user_id, 4, jsonb_build_object('unique_correct_formula_questions', v_formula_correct))
    on conflict (user_id, rank) do nothing;
  end if;

  if exists (select 1 from public.mc_student_rank_achievements a where a.user_id=p_user_id and a.rank=4)
     and v_best_week_tutorial_topics >= 3 then
    insert into public.mc_student_rank_achievements(user_id, rank, evidence)
    values (p_user_id, 5, jsonb_build_object('best_week_joined_tutorial_topics', v_best_week_tutorial_topics))
    on conflict (user_id, rank) do nothing;
  end if;

  select coalesce(max(a.rank), 1)::integer into v_rank
  from public.mc_student_rank_achievements a
  where a.user_id = p_user_id;

  return jsonb_build_object(
    'rank', v_rank,
    'competition_participations', v_competitions,
    'best_week_completed_lessons', v_best_week_lessons,
    'unique_correct_formula_questions', v_formula_correct,
    'best_week_joined_tutorial_topics', v_best_week_tutorial_topics,
    'achievements', coalesce((
      select jsonb_agg(jsonb_build_object('rank', a.rank, 'achieved_at', a.achieved_at, 'evidence', a.evidence) order by a.rank)
      from public.mc_student_rank_achievements a where a.user_id=p_user_id
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.mc_student_rank_evidence(uuid) from public, anon, authenticated;
grant execute on function public.mc_student_rank_evidence(uuid) to service_role;
comment on function public.mc_student_rank_evidence(uuid) is
'Service-role-only student rank calculator. Rank 2 competition; Rank 3 ten completed lessons in one Lagos week; Rank 4 fifty unique correctly answered server-graded formula questions; Rank 5 three distinct teacher-led tutorial topics joined in one Lagos week. Achievements are permanent and sequential.';
