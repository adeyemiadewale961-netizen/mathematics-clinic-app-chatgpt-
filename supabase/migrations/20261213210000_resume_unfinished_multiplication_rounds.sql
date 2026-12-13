create or replace function public.mc_get_current_multiplication_round()
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  v_user uuid := auth.uid();
  v_clinic record;
  v_start timestamptz;
  v_round public.mc_multiplication_rounds%rowtype;
  v_attempt public.mc_multiplication_attempts%rowtype;
  v_questions jsonb := '[]'::jsonb;
  v_answers jsonb := '[]'::jsonb;
  v_a integer;
  v_b integer;
  v_i integer;
  v_done integer;
  v_correct integer;
begin
  if v_user is null then
    raise exception 'Sign in to join multiplication practice';
  end if;

  select a.clinic_id, a.account_role, a.account_status, a.state, a.academic_level
    into v_clinic
  from public.mc_clinic_identity_links l
  join public.mc_clinic_accounts a on a.clinic_id = l.clinic_id
  where l.user_id = v_user;

  if not found or v_clinic.account_role <> 'student' or v_clinic.account_status <> 'active' then
    return jsonb_build_object('available', false);
  end if;

  -- An unfinished challenge remains the student's active challenge for up to 24 hours.
  -- Do not silently abandon it when the next 10-minute window begins.
  select r.*
    into v_round
  from public.mc_multiplication_attempts a
  join public.mc_multiplication_rounds r on r.id = a.round_id
  where a.user_id = v_user
    and a.completed_at is null
    and r.ends_at > now()
  order by a.started_at desc
  limit 1;

  if found then
    select *
      into v_attempt
    from public.mc_multiplication_attempts a
    where a.round_id = v_round.id
      and a.user_id = v_user;

    select count(*), count(*) filter (where is_correct)
      into v_done, v_correct
    from public.mc_multiplication_answers
    where attempt_id = v_attempt.id;

    return jsonb_build_object(
      'available', true,
      'round_id', v_round.id,
      'attempt_id', v_attempt.id,
      'starts_at', v_round.starts_at,
      'ends_at', v_round.ends_at,
      'questions', v_round.questions,
      'answered', v_done,
      'correct_so_far', v_correct,
      'resumed', true
    );
  end if;

  -- A fresh synchronized round is created at each 10-minute boundary.
  v_start := to_timestamp(floor(extract(epoch from now()) / 600) * 600);

  insert into public.mc_multiplication_rounds(starts_at, ends_at, questions, answers)
  values (v_start, v_start + interval '24 hours', '[]'::jsonb, '[]'::jsonb)
  on conflict (starts_at) do nothing;

  select *
    into v_round
  from public.mc_multiplication_rounds
  where starts_at = v_start;

  if jsonb_array_length(v_round.questions) = 0 then
    for v_i in 1..5 loop
      v_a := 2 + floor(random() * 11)::integer;
      v_b := 2 + floor(random() * 11)::integer;
      v_questions := v_questions || jsonb_build_array(
        jsonb_build_object('index', v_i, 'prompt', v_a::text || ' × ' || v_b::text || ' = ?')
      );
      v_answers := v_answers || jsonb_build_array(v_a * v_b);
    end loop;

    update public.mc_multiplication_rounds
    set questions = v_questions, answers = v_answers
    where id = v_round.id;

    select *
      into v_round
    from public.mc_multiplication_rounds
    where id = v_round.id;
  end if;

  insert into public.mc_multiplication_attempts(round_id, user_id, state, academic_level)
  values (
    v_round.id,
    v_user,
    coalesce(nullif(v_clinic.state, ''), 'Unknown'),
    coalesce(v_clinic.academic_level, 1)
  )
  on conflict (round_id, user_id) do nothing;

  select *
    into v_attempt
  from public.mc_multiplication_attempts
  where round_id = v_round.id
    and user_id = v_user;

  select count(*), count(*) filter (where is_correct)
    into v_done, v_correct
  from public.mc_multiplication_answers
  where attempt_id = v_attempt.id;

  if v_attempt.completed_at is not null then
    return jsonb_build_object('available', false, 'completed', true);
  end if;

  return jsonb_build_object(
    'available', true,
    'round_id', v_round.id,
    'attempt_id', v_attempt.id,
    'starts_at', v_round.starts_at,
    'ends_at', v_round.ends_at,
    'questions', v_round.questions,
    'answered', v_done,
    'correct_so_far', v_correct,
    'resumed', false
  );
end;
$$;

revoke all on function public.mc_get_current_multiplication_round() from public, anon;
grant execute on function public.mc_get_current_multiplication_round() to authenticated;
