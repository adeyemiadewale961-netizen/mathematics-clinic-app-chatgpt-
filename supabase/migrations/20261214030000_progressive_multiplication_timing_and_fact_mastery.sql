-- Mathematics Clinic multiplication timing and fact mastery.
-- Level 1: 7 seconds; Level 2: 5 seconds; Level 3: 3 seconds.
alter table public.mc_app_settings
  drop constraint if exists mc_app_settings_multiplication_settings_check;

update public.mc_app_settings
set multiplication_level1_seconds=7,
    multiplication_level2_seconds=5,
    multiplication_level3_seconds=3
where id=true;
alter table public.mc_app_settings
  add constraint mc_app_settings_multiplication_settings_check check (
    multiplication_competition_minute between 0 and 59
    and multiplication_progressive_per_hour between 0 and 6
    and multiplication_school_start_hour between 0 and 23
    and multiplication_school_end_hour between 1 and 24
    and multiplication_school_start_hour < multiplication_school_end_hour
    and multiplication_level1_seconds between 1 and 60
    and multiplication_level2_seconds between 1 and 60
    and multiplication_level3_seconds between 1 and 60
    and multiplication_level1_seconds > multiplication_level2_seconds
    and multiplication_level2_seconds > multiplication_level3_seconds
  );

create table if not exists public.mc_multiplication_fact_mastery (
  user_id uuid not null references auth.users(id) on delete cascade,
  academic_level smallint not null check (academic_level between 1 and 3),
  fact_key text not null,
  next_limit_seconds smallint not null check (next_limit_seconds between 1 and 60),
  correct_fast_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, academic_level, fact_key)
);
alter table public.mc_multiplication_fact_mastery enable row level security;
revoke all on public.mc_multiplication_fact_mastery from anon, authenticated;

create or replace function public.mc_get_multiplication_question_time_limit(p_session_id uuid)
returns integer
language plpgsql security definer set search_path='' as $$
declare
  v_session public.mc_multiplication_sessions%rowtype;
  v_settings record;
  v_base integer;
  v_prompt text;
  v_parts text[];
  v_fact text;
  v_limit integer;
begin
  if auth.uid() is null then raise exception 'Sign in to continue'; end if;
  select * into v_session from public.mc_multiplication_sessions
    where id=p_session_id and user_id=auth.uid() and status='started';
  if not found then raise exception 'Multiplication session is not active'; end if;
  select * into v_settings from public.mc_app_settings where id=true;
  v_base:=case v_session.academic_level
    when 1 then v_settings.multiplication_level1_seconds
    when 2 then v_settings.multiplication_level2_seconds
    else v_settings.multiplication_level3_seconds end;
  v_prompt:=v_session.questions->v_session.question_index->>'prompt';
  v_parts:=regexp_match(v_prompt,'([0-9]+)\s*[×x]\s*([0-9]+)');
  if v_parts is null then return v_base; end if;
  v_fact:=least(v_parts[1]::integer,v_parts[2]::integer)::text||'x'||
    greatest(v_parts[1]::integer,v_parts[2]::integer)::text;
  select m.next_limit_seconds into v_limit
  from public.mc_multiplication_fact_mastery m
  where m.user_id=auth.uid() and m.academic_level=v_session.academic_level and m.fact_key=v_fact;
  return coalesce(v_limit,v_base);
end;
$$;
revoke all on function public.mc_get_multiplication_question_time_limit(uuid) from public;
grant execute on function public.mc_get_multiplication_question_time_limit(uuid) to authenticated;

create or replace function public.mc_submit_multiplication_session_answer(p_session_id uuid,p_answer integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_session public.mc_multiplication_sessions%rowtype;
  v_settings record;
  v_user uuid:=auth.uid();
  v_limit integer;
  v_elapsed integer;
  v_expected integer;
  v_correct boolean;
  v_total integer;
  v_new_count integer;
  v_answered integer;
  v_now timestamptz:=clock_timestamp();
  v_prompt text;
  v_parts text[];
  v_fact text;
begin
  if v_user is null then raise exception 'Sign in to answer'; end if;
  select * into v_session from public.mc_multiplication_sessions
    where id=p_session_id and user_id=v_user for update;
  if not found or v_session.status<>'started' then raise exception 'This multiplication session is no longer active'; end if;
  if v_session.expires_at<=v_now then
    update public.mc_multiplication_sessions set status='missed' where id=v_session.id;
    raise exception 'This multiplication session has expired';
  end if;
  if v_session.awaiting_next then raise exception 'This multiplication question has already been answered'; end if;
  v_total:=jsonb_array_length(v_session.questions);
  if v_session.question_index>=v_total then raise exception 'This session is already complete'; end if;
  select * into v_settings from public.mc_app_settings where id=true;
  v_limit:=case v_session.academic_level when 1 then v_settings.multiplication_level1_seconds
    when 2 then v_settings.multiplication_level2_seconds else v_settings.multiplication_level3_seconds end;
  v_prompt:=v_session.questions->v_session.question_index->>'prompt';
  v_parts:=regexp_match(v_prompt,'([0-9]+)\s*[×x]\s*([0-9]+)');
  if v_parts is not null then
    v_fact:=least(v_parts[1]::integer,v_parts[2]::integer)::text||'x'||
      greatest(v_parts[1]::integer,v_parts[2]::integer)::text;
    select m.next_limit_seconds into v_limit
    from public.mc_multiplication_fact_mastery m
    where m.user_id=v_user and m.academic_level=v_session.academic_level and m.fact_key=v_fact;
    v_limit:=coalesce(v_limit,case v_session.academic_level
      when 1 then v_settings.multiplication_level1_seconds
      when 2 then v_settings.multiplication_level2_seconds
      else v_settings.multiplication_level3_seconds end);
  end if;
  v_elapsed:=greatest(0,round(extract(epoch from (v_now-v_session.question_started_at))*1000)::integer);
  v_expected:=(v_session.answers->>v_session.question_index)::integer;
  v_correct:=(p_answer=v_expected and v_elapsed<=v_limit*1000);
  v_answered:=v_session.question_index+1;
  v_new_count:=v_session.correct_count+case when v_correct then 1 else 0 end;

  update public.mc_multiplication_sessions set
    submitted_answers=jsonb_set(submitted_answers,array[v_session.question_index::text],to_jsonb(p_answer),true),
    question_index=v_answered,correct_count=v_new_count,awaiting_next=(v_answered<v_total),
    total_elapsed_ms=total_elapsed_ms+v_elapsed,
    status=case when v_answered=v_total then 'completed' else status end,
    completed_at=case when v_answered=v_total then v_now else null end
  where id=v_session.id;

  if v_correct and v_fact is not null then
    insert into public.mc_multiplication_fact_mastery(user_id,academic_level,fact_key,next_limit_seconds,correct_fast_count,updated_at)
    values(v_user,v_session.academic_level,v_fact,greatest(1,v_limit-1),1,v_now)
    on conflict(user_id,academic_level,fact_key) do update set
      next_limit_seconds=greatest(1,least(public.mc_multiplication_fact_mastery.next_limit_seconds,v_limit-1)),
      correct_fast_count=public.mc_multiplication_fact_mastery.correct_fast_count+1,
      updated_at=excluded.updated_at;
  end if;

  if v_answered=v_total then
    insert into public.mc_learning_activity(user_id,activity_type,source_id,quantity,occurred_at,metadata)
    values(v_user,'multiplication_table',v_session.id::text,v_total,v_now,
      jsonb_build_object('mode',v_session.activity_type,'table_number',v_session.table_number,
        'correct',v_new_count,'total',v_total,'elapsed_ms',v_session.total_elapsed_ms+v_elapsed))
    on conflict(user_id,activity_type,source_id) do nothing;
  end if;
  return jsonb_build_object('correct',v_correct,'correct_count',v_new_count,'question_number',v_answered,
    'completed',v_answered=v_total,'total',v_total,'elapsed_ms',v_elapsed,
    'time_limit_seconds',v_limit,'time_expired',v_elapsed>v_limit*1000);
end;
$$;
revoke all on function public.mc_submit_multiplication_session_answer(uuid,integer) from public;
grant execute on function public.mc_submit_multiplication_session_answer(uuid,integer) to authenticated;
