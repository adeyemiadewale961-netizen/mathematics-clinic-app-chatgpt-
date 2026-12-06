
create table if not exists public.mc_multiplication_rounds (
 id uuid primary key default gen_random_uuid(), starts_at timestamptz not null unique,
 ends_at timestamptz not null, questions jsonb not null, answers jsonb not null,
 created_at timestamptz not null default now(),
 check(jsonb_array_length(questions)=5),check(jsonb_array_length(answers)=5)
);
create table if not exists public.mc_multiplication_attempts (
 id uuid primary key default gen_random_uuid(), round_id uuid not null references public.mc_multiplication_rounds(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, state text not null, academic_level smallint not null,
 started_at timestamptz not null default now(), completed_at timestamptz,
 correct_count smallint not null default 0 check(correct_count between 0 and 5),
 total_elapsed_ms integer not null default 0 check(total_elapsed_ms>=0), unique(round_id,user_id)
);
create index if not exists mc_multiplication_state_rank_idx on public.mc_multiplication_attempts(round_id,state,correct_count desc,total_elapsed_ms asc) where completed_at is not null;
create table if not exists public.mc_multiplication_answers (
 id uuid primary key default gen_random_uuid(), attempt_id uuid not null references public.mc_multiplication_attempts(id) on delete cascade,
 question_index smallint not null check(question_index between 1 and 5), submitted_answer integer not null,
 is_correct boolean not null, answered_at timestamptz not null default now(), elapsed_ms integer not null check(elapsed_ms>=0),
 unique(attempt_id,question_index)
);
alter table public.mc_multiplication_rounds enable row level security;
alter table public.mc_multiplication_attempts enable row level security;
alter table public.mc_multiplication_answers enable row level security;
revoke all on public.mc_multiplication_rounds,public.mc_multiplication_attempts,public.mc_multiplication_answers from anon,authenticated;
alter table public.mc_points_ledger drop constraint if exists mc_points_ledger_event_type_check;
alter table public.mc_points_ledger add constraint mc_points_ledger_event_type_check check(event_type=any(array['correct_answer_reward','competition_completion_reward','lesson_reward','points_conversion','admin_adjustment','reversal','multiplication_table_reward']));

create or replace function public.mc_get_current_multiplication_round() returns jsonb
language plpgsql security definer set search_path=public as $$
declare
 v_user uuid:=auth.uid(); v_clinic record; v_start timestamptz; v_round public.mc_multiplication_rounds%rowtype;
 v_attempt public.mc_multiplication_attempts%rowtype; v_questions jsonb:='[]'::jsonb; v_answers jsonb:='[]'::jsonb;
 v_a integer; v_b integer; v_i integer; v_done integer;
begin
 if v_user is null then raise exception 'Sign in to join multiplication practice'; end if;
 select a.clinic_id,a.account_role,a.account_status,a.state,a.academic_level into v_clinic
 from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=v_user;
 if not found or v_clinic.account_role<>'student' or v_clinic.account_status<>'active' then return jsonb_build_object('available',false); end if;
 v_start:=to_timestamp(floor(extract(epoch from now())/600)*600);
 insert into public.mc_multiplication_rounds(starts_at,ends_at,questions,answers)
 values(v_start,v_start+interval '10 minutes','[]'::jsonb,'[]'::jsonb) on conflict(starts_at) do nothing;
 select * into v_round from public.mc_multiplication_rounds where starts_at=v_start;
 if jsonb_array_length(v_round.questions)=0 then
  for v_i in 1..5 loop
   v_a:=2+floor(random()*11)::integer; v_b:=2+floor(random()*11)::integer;
   v_questions:=v_questions||jsonb_build_array(jsonb_build_object('index',v_i,'prompt',v_a::text||' × '||v_b::text||' = ?'));
   v_answers:=v_answers||jsonb_build_array(v_a*v_b);
  end loop;
  update public.mc_multiplication_rounds set questions=v_questions,answers=v_answers where id=v_round.id;
  select * into v_round from public.mc_multiplication_rounds where id=v_round.id;
 end if;
 insert into public.mc_multiplication_attempts(round_id,user_id,state,academic_level)
 values(v_round.id,v_user,coalesce(nullif(v_clinic.state,''),'Unknown'),coalesce(v_clinic.academic_level,1))
 on conflict(round_id,user_id) do nothing;
 select * into v_attempt from public.mc_multiplication_attempts where round_id=v_round.id and user_id=v_user;
 select count(*) into v_done from public.mc_multiplication_answers where attempt_id=v_attempt.id;
 if v_attempt.completed_at is not null then return jsonb_build_object('available',false,'completed',true); end if;
 return jsonb_build_object('available',true,'round_id',v_round.id,'attempt_id',v_attempt.id,'starts_at',v_round.starts_at,'ends_at',v_round.ends_at,'questions',v_round.questions,'answered',v_done);
end;
$$;

create or replace function public.mc_submit_multiplication_answer(p_attempt_id uuid,p_question_index integer,p_answer integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_user uuid:=auth.uid(); v_attempt public.mc_multiplication_attempts%rowtype; v_round public.mc_multiplication_rounds%rowtype;
 v_expected integer; v_previous timestamptz; v_now timestamptz:=clock_timestamp(); v_elapsed integer; v_correct boolean;
 v_count integer; v_total_ms integer; v_points integer; v_balance integer; v_rank integer; v_state_total integer;
begin
 if v_user is null then raise exception 'Sign in to submit your answer'; end if;
 select * into v_attempt from public.mc_multiplication_attempts where id=p_attempt_id and user_id=v_user for update;
 if not found then raise exception 'Multiplication round not found'; end if;
 if v_attempt.completed_at is not null then raise exception 'This round has already been completed'; end if;
 select * into v_round from public.mc_multiplication_rounds where id=v_attempt.round_id;
 if v_now>v_round.ends_at then raise exception 'This round has ended'; end if;
 if p_question_index<1 or p_question_index>5 then raise exception 'Invalid question'; end if;
 select count(*) into v_count from public.mc_multiplication_answers where attempt_id=v_attempt.id;
 if p_question_index<>v_count+1 then raise exception 'Answer the questions in order'; end if;
 v_expected:=(v_round.answers->>(p_question_index-1))::integer;
 select answered_at into v_previous from public.mc_multiplication_answers where attempt_id=v_attempt.id order by question_index desc limit 1;
 v_elapsed:=greatest(0,least(600000,round(extract(epoch from (v_now-coalesce(v_previous,v_attempt.started_at)))*1000)::integer));
 v_correct:=(p_answer=v_expected);
 insert into public.mc_multiplication_answers(attempt_id,question_index,submitted_answer,is_correct,answered_at,elapsed_ms)
 values(v_attempt.id,p_question_index,p_answer,v_correct,v_now,v_elapsed);
 select count(*) filter(where is_correct),sum(elapsed_ms),count(*) into v_points,v_total_ms,v_count
 from public.mc_multiplication_answers where attempt_id=v_attempt.id;
 if v_count=5 then
  update public.mc_multiplication_attempts set completed_at=v_now,correct_count=v_points,total_elapsed_ms=v_total_ms where id=v_attempt.id;
  if v_points>0 then
   insert into public.mc_points_accounts(user_id,balance) values(v_user,v_points)
   on conflict(user_id) do update set balance=public.mc_points_accounts.balance+excluded.balance,updated_at=now() returning balance into v_balance;
   insert into public.mc_points_ledger(user_id,actor_user_id,points_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)
   values(v_user,v_user,v_points,v_balance,'multiplication_table_reward','multiplication:'||v_round.id::text,'multiplication_table',v_round.id::text,jsonb_build_object('correct',v_points,'total',5,'elapsed_ms',v_total_ms))
   on conflict(user_id,idempotency_key) do nothing;
  end if;
  insert into public.mc_learning_activity(user_id,activity_type,source_id,quantity,occurred_at,metadata)
  values(v_user,'multiplication_table',v_round.id::text,5,v_now,jsonb_build_object('correct',v_points,'elapsed_ms',v_total_ms,'state',v_attempt.state))
  on conflict(user_id,activity_type,source_id) do nothing;
  select count(*) into v_state_total from public.mc_multiplication_attempts where round_id=v_round.id and state=v_attempt.state and completed_at is not null;
  select count(*)+1 into v_rank from public.mc_multiplication_attempts where round_id=v_round.id and state=v_attempt.state and completed_at is not null
   and (correct_count>v_points or (correct_count=v_points and total_elapsed_ms<v_total_ms) or (correct_count=v_points and total_elapsed_ms=v_total_ms and completed_at<v_now));
  return jsonb_build_object('correct',v_correct,'completed',true,'correct_count',v_points,'total',5,'elapsed_ms',v_total_ms,'points_awarded',v_points,'state_rank',v_rank,'state_total',v_state_total);
 end if;
 return jsonb_build_object('correct',v_correct,'completed',false,'correct_count',v_points,'answered',v_count,'total',5,'elapsed_ms',v_elapsed);
end;
$$;
revoke all on function public.mc_get_current_multiplication_round() from public,anon;
revoke all on function public.mc_submit_multiplication_answer(uuid,integer,integer) from public,anon;
grant execute on function public.mc_get_current_multiplication_round() to authenticated;
grant execute on function public.mc_submit_multiplication_answer(uuid,integer,integer) to authenticated;
