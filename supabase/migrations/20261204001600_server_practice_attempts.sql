-- Server-authoritative practice attempts and answer checking.
-- REVIEW ONLY: do not apply to a live project without explicit approval.

create table if not exists public.mc_practice_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question_ids uuid[] not null check (cardinality(question_ids) between 1 and 100),
  responses jsonb not null default '{}'::jsonb check (jsonb_typeof(responses) = 'object'),
  score integer not null default 0 check (score >= 0),
  status text not null default 'in_progress' check (status in ('in_progress','completed','expired')),
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists mc_practice_attempts_owner_idx
  on public.mc_practice_attempts(user_id, started_at desc);

alter table public.mc_practice_attempts enable row level security;
revoke all on public.mc_practice_attempts from anon, authenticated;
grant all on public.mc_practice_attempts to service_role;

create or replace function public.mc_submit_practice_answer(
  p_attempt_id uuid,
  p_user_id uuid,
  p_question_id uuid,
  p_choice text,
  p_is_correct boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.mc_practice_attempts%rowtype;
  v_key text;
  v_responses jsonb;
  v_score integer;
begin
  if p_choice not in ('A','B','C','D','E') then
    raise exception 'Invalid answer choice' using errcode = '22023';
  end if;

  select * into v_attempt
  from public.mc_practice_attempts
  where id = p_attempt_id and user_id = p_user_id
  for update;

  if not found then
    raise exception 'Practice attempt not found' using errcode = 'P0002';
  end if;
  if v_attempt.status <> 'in_progress' then
    raise exception 'Practice attempt is not active' using errcode = '55000';
  end if;
  if not (p_question_id = any(v_attempt.question_ids)) then
    raise exception 'Question does not belong to this attempt' using errcode = '22023';
  end if;

  v_key := p_question_id::text;
  if v_attempt.responses ? v_key then
    return jsonb_build_object(
      'ok', true, 'duplicate', true,
      'is_correct', (v_attempt.responses -> v_key ->> 'is_correct')::boolean,
      'score', v_attempt.score
    );
  end if;

  v_responses := v_attempt.responses || jsonb_build_object(
    v_key, jsonb_build_object('choice', p_choice, 'is_correct', p_is_correct)
  );
  v_score := v_attempt.score + case when p_is_correct then 1 else 0 end;

  update public.mc_practice_attempts
  set responses = v_responses,
      score = v_score,
      status = case when jsonb_object_length(v_responses) >= cardinality(question_ids)
        then 'completed' else 'in_progress' end,
      completed_at = case when jsonb_object_length(v_responses) >= cardinality(question_ids)
        then now() else null end
  where id = p_attempt_id;

  return jsonb_build_object(
    'ok', true, 'duplicate', false,
    'is_correct', p_is_correct,
    'score', v_score,
    'completed', jsonb_object_length(v_responses) >= cardinality(v_attempt.question_ids)
  );
end;
$$;

revoke all on function public.mc_submit_practice_answer(uuid,uuid,uuid,text,boolean)
  from public, anon, authenticated;
grant execute on function public.mc_submit_practice_answer(uuid,uuid,uuid,text,boolean)
  to service_role;

comment on table public.mc_practice_attempts is
'Private server-owned practice attempts. Students cannot read or alter authoritative scores directly.';
