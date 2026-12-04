-- Move the final correctness decision into the database transaction.
-- REVIEW ONLY: do not apply to a live project without explicit approval.

create or replace function public.mc_submit_practice_answer(
  p_attempt_id uuid,
  p_user_id uuid,
  p_question_id uuid,
  p_choice text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.mc_practice_attempts%rowtype;
  v_key text;
  v_correct_answer text;
  v_is_correct boolean;
  v_responses jsonb;
  v_score integer;
  v_completed boolean;
  v_answer_count integer;
begin
  if p_choice is null or p_choice not in ('A','B','C','D','E') then
    raise exception 'Invalid answer choice' using errcode = '22023';
  end if;

  select * into v_attempt
  from public.mc_practice_attempts
  where id = p_attempt_id and user_id = p_user_id
  for update;

  if not found then
    raise exception 'Practice attempt not found' using errcode = 'P0002';
  end if;
  if not (p_question_id = any(v_attempt.question_ids)) then
    raise exception 'Question does not belong to this attempt' using errcode = '22023';
  end if;

  v_key := p_question_id::text;
  -- Return the original result for retries, including after the attempt is completed.
  if v_attempt.responses ? v_key then
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'is_correct', (v_attempt.responses -> v_key ->> 'is_correct')::boolean,
      'score', v_attempt.score,
      'completed', v_attempt.status = 'completed'
    );
  end if;

  if v_attempt.status <> 'in_progress' then
    raise exception 'Practice attempt is not active' using errcode = '55000';
  end if;

  select a.correct_answer into v_correct_answer
  from public.mc_question_answers a
  join public.mc_question_bank q on q.id = a.question_id
  where a.question_id = p_question_id and q.status = 'approved';

  if not found then
    raise exception 'Approved question answer key not found' using errcode = 'P0002';
  end if;

  v_is_correct := p_choice = v_correct_answer;
  v_responses := v_attempt.responses || jsonb_build_object(
    v_key, jsonb_build_object('choice', p_choice, 'is_correct', v_is_correct)
  );
  v_score := v_attempt.score + case when v_is_correct then 1 else 0 end;
  select count(*) into v_answer_count from jsonb_object_keys(v_responses);
  v_completed := v_answer_count >= cardinality(v_attempt.question_ids);

  update public.mc_practice_attempts
  set responses = v_responses,
      score = v_score,
      status = case when v_completed then 'completed' else 'in_progress' end,
      completed_at = case when v_completed then now() else null end
  where id = p_attempt_id;

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'is_correct', v_is_correct,
    'score', v_score,
    'completed', v_completed
  );
end;
$$;

revoke all on function public.mc_submit_practice_answer(uuid,uuid,uuid,text,boolean)
  from public, anon, authenticated, service_role;
revoke all on function public.mc_submit_practice_answer(uuid,uuid,uuid,text)
  from public, anon, authenticated;
grant execute on function public.mc_submit_practice_answer(uuid,uuid,uuid,text)
  to service_role;
