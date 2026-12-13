
alter table public.mc_app_settings
  add column if not exists multiplication_enabled boolean not null default true,
  add column if not exists multiplication_competition_minute smallint not null default 30,
  add column if not exists multiplication_progressive_per_hour smallint not null default 2,
  add column if not exists multiplication_school_start_hour smallint not null default 7,
  add column if not exists multiplication_school_end_hour smallint not null default 15,
  add column if not exists multiplication_level1_seconds smallint not null default 20,
  add column if not exists multiplication_level2_seconds smallint not null default 12,
  add column if not exists multiplication_level3_seconds smallint not null default 8;

alter table public.mc_app_settings
  drop constraint if exists mc_app_settings_multiplication_settings_check;
alter table public.mc_app_settings
  add constraint mc_app_settings_multiplication_settings_check check (
    multiplication_competition_minute between 0 and 59
    and multiplication_progressive_per_hour between 0 and 6
    and multiplication_school_start_hour between 0 and 23
    and multiplication_school_end_hour between 1 and 24
    and multiplication_school_start_hour <> multiplication_school_end_hour
    and multiplication_level1_seconds between 5 and 60
    and multiplication_level2_seconds between 5 and 60
    and multiplication_level3_seconds between 5 and 60
  );

create table if not exists public.mc_multiplication_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_type text not null check (activity_type in ('progressive','hourly_challenge')),
  local_hour timestamptz not null,
  slot smallint not null default 0,
  academic_level smallint not null,
  state text not null,
  country text not null default 'Nigeria',
  table_number smallint,
  questions jsonb not null,
  answers jsonb not null default '[]'::jsonb,
  submitted_answers jsonb not null default '[]'::jsonb,
  question_index smallint not null default 0 check(question_index between 0 and 12),
  correct_count smallint not null default 0 check(correct_count between 0 and 12),
  awaiting_next boolean not null default false,
  status text not null default 'started' check(status in ('started','completed','cancelled','missed')),
  started_at timestamptz not null default now(),
  question_started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  completed_at timestamptz,
  total_elapsed_ms integer not null default 0 check(total_elapsed_ms >= 0),
  created_at timestamptz not null default now(),
  unique(user_id, activity_type, local_hour, slot),
  check(jsonb_typeof(questions)='array'),
  check(jsonb_typeof(answers)='array')
);
create index if not exists mc_multiplication_sessions_hourly_rank_idx
  on public.mc_multiplication_sessions(local_hour, country, state, correct_count desc, total_elapsed_ms asc)
  where activity_type='hourly_challenge' and status='completed';
create index if not exists mc_multiplication_sessions_user_recent_idx
  on public.mc_multiplication_sessions(user_id, created_at desc);
alter table public.mc_multiplication_sessions enable row level security;
revoke all on public.mc_multiplication_sessions from anon, authenticated;

create or replace function public.mc_get_multiplication_settings()
returns jsonb language sql security definer set search_path='' as $$
  select jsonb_build_object(
    'enabled', multiplication_enabled,
    'competition_minute', multiplication_competition_minute,
    'progressive_per_hour', multiplication_progressive_per_hour,
    'school_start_hour', multiplication_school_start_hour,
    'school_end_hour', multiplication_school_end_hour,
    'level1_seconds', multiplication_level1_seconds,
    'level2_seconds', multiplication_level2_seconds,
    'level3_seconds', multiplication_level3_seconds
  ) from public.mc_app_settings where id=true;
$$;

create or replace function public.mc_update_multiplication_settings(
  p_enabled boolean,
  p_competition_minute integer,
  p_progressive_per_hour integer,
  p_school_start_hour integer,
  p_school_end_hour integer,
  p_level1_seconds integer,
  p_level2_seconds integer,
  p_level3_seconds integer
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.user_roles r
    where r.user_id=auth.uid() and r.role='director' and r.branch_id is null
  ) then raise exception 'Only the Director can change multiplication settings'; end if;
  update public.mc_app_settings set
    multiplication_enabled=p_enabled,
    multiplication_competition_minute=p_competition_minute,
    multiplication_progressive_per_hour=p_progressive_per_hour,
    multiplication_school_start_hour=p_school_start_hour,
    multiplication_school_end_hour=p_school_end_hour,
    multiplication_level1_seconds=p_level1_seconds,
    multiplication_level2_seconds=p_level2_seconds,
    multiplication_level3_seconds=p_level3_seconds,
    updated_by=auth.uid(), updated_at=now()
  where id=true;
  return found;
end;
$$;

create or replace function public.mc_get_multiplication_activity()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_user uuid:=auth.uid();
  v_account record;
  v_settings record;
  v_local timestamp;
  v_hour timestamptz;
  v_minute integer;
  v_hour_of_day integer;
  v_session public.mc_multiplication_sessions%rowtype;
  v_slot integer;
  v_segment integer;
  v_target integer;
  v_table integer;
  v_multipliers integer[];
  v_questions jsonb:='[]'::jsonb;
  v_answers jsonb:='[]'::jsonb;
  v_i integer;
  v_a integer;
  v_b integer;
  v_seconds integer;
  v_mode text;
begin
  if v_user is null then raise exception 'Sign in to continue'; end if;
  select a.account_role,a.account_status,a.state,a.country,a.academic_level
    into v_account
  from public.mc_clinic_identity_links l
  join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
  where l.user_id=v_user;
  if not found or v_account.account_role<>'student' or v_account.account_status<>'active' then
    return jsonb_build_object('available',false);
  end if;
  select * into v_settings from public.mc_app_settings where id=true;
  if not coalesce(v_settings.multiplication_enabled,true) then return jsonb_build_object('available',false); end if;

  v_local:=now() at time zone 'Africa/Lagos';
  v_hour:=date_trunc('hour',v_local) at time zone 'Africa/Lagos';
  v_minute:=extract(minute from v_local)::integer;
  v_hour_of_day:=extract(hour from v_local)::integer;
  update public.mc_multiplication_sessions
    set status='missed'
    where user_id=v_user and status='started' and expires_at<=now();

  select * into v_session from public.mc_multiplication_sessions
    where user_id=v_user and status='started' and expires_at>now()
    order by case activity_type when 'hourly_challenge' then 0 else 1 end,created_at
    limit 1;
  if found then
    return jsonb_build_object(
      'available',true,'activity_type',v_session.activity_type,'session_id',v_session.id,
      'table_number',v_session.table_number,'questions',v_session.questions,
      'question_index',v_session.question_index,'correct_count',v_session.correct_count,
      'awaiting_next',v_session.awaiting_next,'seconds_per_question',
      case v_session.academic_level when 1 then v_settings.multiplication_level1_seconds
        when 2 then v_settings.multiplication_level2_seconds else v_settings.multiplication_level3_seconds end,
      'expires_at',v_session.expires_at
    );
  end if;

  if v_hour_of_day>=v_settings.multiplication_school_start_hour
     and v_hour_of_day<v_settings.multiplication_school_end_hour then
    return jsonb_build_object('available',false,'reason','school_hours');
  end if;

  -- The shared hourly competition opens at the Director-controlled minute.
  if v_minute>=v_settings.multiplication_competition_minute then
    select * into v_session from public.mc_multiplication_sessions
      where user_id=v_user and activity_type='hourly_challenge' and local_hour=v_hour limit 1;
    if found then
      if v_session.status='started' and v_session.expires_at>now() then
        return jsonb_build_object('available',true,'activity_type','hourly_challenge','session_id',v_session.id,
          'questions',v_session.questions,'question_index',v_session.question_index,
          'correct_count',v_session.correct_count,'awaiting_next',v_session.awaiting_next,
          'seconds_per_question',case v_session.academic_level when 1 then v_settings.multiplication_level1_seconds
            when 2 then v_settings.multiplication_level2_seconds else v_settings.multiplication_level3_seconds end,
          'expires_at',v_session.expires_at);
      end if;
    else
      v_mode:='hourly_challenge';
      v_slot:=0;
      v_table:=null;
      v_i:=5;
      v_multipliers:=array(select x from generate_series(2,12) x order by random());
      for v_i in 1..5 loop
        if v_account.academic_level=1 then
          if random()<0.70 then v_a:=2+floor(random()*7)::integer; else v_a:=9+floor(random()*4)::integer; end if;
          v_b:=1+floor(random()*12)::integer;
        elsif v_account.academic_level=2 then
          v_a:=4+floor(random()*9)::integer; v_b:=1+floor(random()*12)::integer;
        else
          v_a:=6+floor(random()*7)::integer; v_b:=6+floor(random()*7)::integer;
        end if;
        v_questions:=v_questions||jsonb_build_array(jsonb_build_object('prompt',v_a::text||' × '||v_b::text||' = ?'));
        v_answers:=v_answers||jsonb_build_array(v_a*v_b);
      end loop;
      insert into public.mc_multiplication_sessions(user_id,activity_type,local_hour,slot,academic_level,state,country,questions,answers,expires_at)
      values(v_user,'hourly_challenge',v_hour,0,coalesce(v_account.academic_level,1),
        coalesce(nullif(v_account.state,''),'Unknown'),coalesce(nullif(v_account.country,''),'Nigeria'),
        v_questions,v_answers,v_hour+interval '1 hour')
      returning * into v_session;
      return jsonb_build_object('available',true,'activity_type','hourly_challenge','session_id',v_session.id,
        'questions',v_session.questions,'question_index',0,'correct_count',0,'awaiting_next',false,
        'seconds_per_question',case v_session.academic_level when 1 then v_settings.multiplication_level1_seconds
          when 2 then v_settings.multiplication_level2_seconds else v_settings.multiplication_level3_seconds end,
        'expires_at',v_session.expires_at);
    end if;
  end if;

  -- Two personal progressive sessions are assigned to separate random windows per hour.
  for v_slot in 0..greatest(0,v_settings.multiplication_progressive_per_hour-1) loop
    v_segment:=floor(59::numeric/greatest(1,v_settings.multiplication_progressive_per_hour))::integer;
    v_target:=v_slot*v_segment + mod(abs(hashtextextended(v_user::text||v_hour::text||v_slot::text,0)),greatest(1,v_segment))::integer;
    if v_target>=30 then v_target:=v_target+1; end if;
    if v_minute between v_target and least(59,v_target+1) then
      select min(t) into v_table from generate_series(2,12) t
      where not exists (
        select 1 from public.mc_multiplication_sessions p
        where p.user_id=v_user and p.activity_type='progressive' and p.table_number=t
          and p.status='completed' and p.correct_count>=9
      );
      if v_table is null then return jsonb_build_object('available',false,'progress_complete',true); end if;
      v_multipliers:=array(select x from generate_series(1,12) x order by random());
      for v_i in 1..12 loop
        v_a:=v_table; v_b:=v_multipliers[v_i];
        v_questions:=v_questions||jsonb_build_array(jsonb_build_object('prompt',v_a::text||' × '||v_b::text||' = ?'));
        v_answers:=v_answers||jsonb_build_array(v_a*v_b);
      end loop;
      insert into public.mc_multiplication_sessions(user_id,activity_type,local_hour,slot,academic_level,state,country,table_number,questions,answers,expires_at)
      values(v_user,'progressive',v_hour,v_slot,coalesce(v_account.academic_level,1),
        coalesce(nullif(v_account.state,''),'Unknown'),coalesce(nullif(v_account.country,''),'Nigeria'),
        v_table,v_questions,v_answers,v_hour+interval '1 hour')
      on conflict(user_id,activity_type,local_hour,slot) do nothing;
      select * into v_session from public.mc_multiplication_sessions
        where user_id=v_user and activity_type='progressive' and local_hour=v_hour and slot=v_slot;
      if v_session.status='started' then
        return jsonb_build_object('available',true,'activity_type','progressive','session_id',v_session.id,
          'table_number',v_session.table_number,'questions',v_session.questions,'question_index',v_session.question_index,
          'correct_count',v_session.correct_count,'awaiting_next',v_session.awaiting_next,
          'seconds_per_question',case v_session.academic_level when 1 then v_settings.multiplication_level1_seconds
            when 2 then v_settings.multiplication_level2_seconds else v_settings.multiplication_level3_seconds end,
          'expires_at',v_session.expires_at);
      end if;
    end if;
  end loop;
  return jsonb_build_object('available',false);
end;
$$;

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
begin
  if v_user is null then raise exception 'Sign in to answer'; end if;
  select * into v_session from public.mc_multiplication_sessions
    where id=p_session_id and user_id=v_user for update;
  if not found or v_session.status<>'started' then raise exception 'This multiplication session is no longer active'; end if;
  if v_session.expires_at<=v_now then
    update public.mc_multiplication_sessions set status='missed' where id=v_session.id;
    raise exception 'This multiplication session has expired';
  end if;
  if v_session.awaiting_next then raise exception 'Press Next to continue to the next question'; end if;
  v_total:=jsonb_array_length(v_session.questions);
  if v_session.question_index>=v_total then raise exception 'This session is already complete'; end if;
  select * into v_settings from public.mc_app_settings where id=true;
  v_limit:=case v_session.academic_level when 1 then v_settings.multiplication_level1_seconds
    when 2 then v_settings.multiplication_level2_seconds else v_settings.multiplication_level3_seconds end;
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

create or replace function public.mc_advance_multiplication_session(p_session_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_session public.mc_multiplication_sessions%rowtype;
begin
  if v_user is null then raise exception 'Sign in to continue'; end if;
  select * into v_session from public.mc_multiplication_sessions
    where id=p_session_id and user_id=v_user for update;
  if not found or v_session.status<>'started' or not v_session.awaiting_next then return false; end if;
  update public.mc_multiplication_sessions set awaiting_next=false,question_started_at=clock_timestamp()
    where id=p_session_id;
  return true;
end;
$$;

create or replace function public.mc_cancel_hourly_multiplication_session(p_session_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  update public.mc_multiplication_sessions set status='cancelled'
  where id=p_session_id and user_id=auth.uid() and activity_type='hourly_challenge' and status='started';
  return found;
end;
$$;

create or replace function public.mc_get_my_hourly_multiplication_leaderboard(p_hour_start timestamptz default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_user uuid:=auth.uid();
  v_hour timestamptz:=coalesce(p_hour_start,date_trunc('hour',(now() at time zone 'Africa/Lagos')) at time zone 'Africa/Lagos'-interval '1 hour');
  v_state text;
  v_country text;
  v_session public.mc_multiplication_sessions%rowtype;
  v_state_rank integer;
  v_national_rank integer;
  v_state_total integer;
  v_national_total integer;
  v_rows jsonb;
begin
  if v_user is null then raise exception 'Sign in to view standings'; end if;
  select * into v_session from public.mc_multiplication_sessions
    where user_id=v_user and activity_type='hourly_challenge' and local_hour=v_hour and status='completed';
  if not found then return jsonb_build_object('available',false); end if;
  v_state:=v_session.state; v_country:=v_session.country;
  with ranked as (
    select s.user_id,s.state,s.country,s.correct_count,s.total_elapsed_ms,
      row_number() over(partition by s.state order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) state_rank,
      row_number() over(partition by s.country order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) national_rank
    from public.mc_multiplication_sessions s
    where s.activity_type='hourly_challenge' and s.local_hour=v_hour and s.status='completed'
  )
  select max(state_rank) filter(where user_id=v_user),max(national_rank) filter(where user_id=v_user),
    count(*) filter(where state=v_state),count(*) filter(where country=v_country)
  into v_state_rank,v_national_rank,v_state_total,v_national_total from ranked;
  with ranked as (
    select s.user_id,a.full_name,s.state,s.correct_count,s.total_elapsed_ms,
      row_number() over(partition by s.state order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) state_rank,
      row_number() over(partition by s.country order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) national_rank
    from public.mc_multiplication_sessions s
    join public.mc_clinic_identity_links l on l.user_id=s.user_id
    join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
    where s.activity_type='hourly_challenge' and s.local_hour=v_hour and s.status='completed'
  )
  select coalesce(jsonb_agg(jsonb_build_object('name',full_name,'state',state,'score',correct_count,
      'state_rank',state_rank,'national_rank',national_rank) order by national_rank) filter(where country=v_country),'[]'::jsonb)
  into v_rows from ranked;
  return jsonb_build_object('available',true,'hour_start',v_hour,'score',v_session.correct_count,
    'state_rank',v_state_rank,'national_rank',v_national_rank,'state_total',v_state_total,
    'national_total',v_national_total,'standings',v_rows);
end;
$$;

create or replace function public.mc_schedule_multiplication_notifications()
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_local timestamp:=now() at time zone 'Africa/Lagos';
  v_hour timestamptz:=date_trunc('hour',v_local) at time zone 'Africa/Lagos';
  v_minute integer:=extract(minute from v_local)::integer;
  v_hour_num integer:=extract(hour from v_local)::integer;
  v_settings record;
  v_count integer:=0;
  v_added integer:=0;
begin
  select * into v_settings from public.mc_app_settings where id=true;
  if not coalesce(v_settings.multiplication_enabled,true)
    or v_hour_num>=v_settings.multiplication_school_start_hour and v_hour_num<v_settings.multiplication_school_end_hour then
    return 0;
  end if;
  if v_minute=v_settings.multiplication_competition_minute then
    insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
    select l.user_id,'multiplication','Multiplication Table Challenge',
      'Your hourly multiplication challenge is ready. You have until the end of this hour.',
      jsonb_build_object('type','multiplication_activity','activity_type','hourly_challenge','hour_start',v_hour),
      now(),'multiplication-hourly:'||l.user_id::text||':'||v_hour::text
    from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
    where a.account_role='student' and a.account_status='active'
    on conflict(idempotency_key) do nothing;
    get diagnostics v_count=row_count;
  end if;
  if v_settings.multiplication_progressive_per_hour>0 then
    insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
    select l.user_id,'multiplication','Your multiplication progress session',
      'A short personal multiplication-table session is ready. Complete all 12 questions to track your mastery.',
      jsonb_build_object('type','multiplication_activity','activity_type','progressive','hour_start',v_hour),
      now(),'multiplication-progressive:'||l.user_id::text||':'||v_hour::text||':'||slot.slot
    from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
    cross join lateral generate_series(0,v_settings.multiplication_progressive_per_hour-1) slot(slot)
    where a.account_role='student' and a.account_status='active'
      and v_minute = (
        (slot.slot*floor(59::numeric/greatest(1,v_settings.multiplication_progressive_per_hour)))::integer
        + mod(abs(hashtextextended(l.user_id::text||v_hour::text||slot.slot::text,0)),
          greatest(1,floor(59::numeric/greatest(1,v_settings.multiplication_progressive_per_hour))::bigint))::integer
        + case when ((slot.slot*floor(59::numeric/greatest(1,v_settings.multiplication_progressive_per_hour)))::integer
          + mod(abs(hashtextextended(l.user_id::text||v_hour::text||slot.slot::text,0)),
          greatest(1,floor(59::numeric/greatest(1,v_settings.multiplication_progressive_per_hour))::bigint))::integer)>=30 then 1 else 0 end
      )
    on conflict(idempotency_key) do nothing;
    get diagnostics v_added=row_count;
    v_count:=v_count+v_added;
  end if;
  return v_count;
end;
$$;

create or replace function public.mc_finalize_hourly_multiplication_results()
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_hour timestamptz:=date_trunc('hour',(now() at time zone 'Africa/Lagos')) at time zone 'Africa/Lagos'-interval '1 hour';
  v_count integer;
begin
  with ranked as (
    select s.*,row_number() over(partition by s.state order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) state_rank,
      count(*) over(partition by s.state) state_total,
      row_number() over(partition by s.country order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) national_rank,
      count(*) over(partition by s.country) national_total
    from public.mc_multiplication_sessions s
    where s.activity_type='hourly_challenge' and s.local_hour=v_hour and s.status='completed'
  )
  insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
  select r.user_id,'multiplication','Your hourly multiplication result',
    'You scored '||r.correct_count||'/5. State rank: #'||r.state_rank||' of '||r.state_total||
      '. National rank: #'||r.national_rank||' of '||r.national_total||'.',
    jsonb_build_object('type','multiplication_result','hour_start',v_hour,'score',r.correct_count,
      'state_rank',r.state_rank,'state_total',r.state_total,'national_rank',r.national_rank,'national_total',r.national_total),
    now(),'multiplication-result:'||r.user_id::text||':'||v_hour::text
  from ranked r
  on conflict(idempotency_key) do nothing;
  get diagnostics v_count=row_count;
  return v_count;
end;
$$;

revoke all on function public.mc_get_multiplication_settings() from public,anon;
revoke all on function public.mc_update_multiplication_settings(boolean,integer,integer,integer,integer,integer,integer,integer) from public,anon;
revoke all on function public.mc_get_multiplication_activity() from public,anon;
revoke all on function public.mc_submit_multiplication_session_answer(uuid,integer) from public,anon;
revoke all on function public.mc_advance_multiplication_session(uuid) from public,anon;
revoke all on function public.mc_cancel_hourly_multiplication_session(uuid) from public,anon;
revoke all on function public.mc_get_my_hourly_multiplication_leaderboard(timestamptz) from public,anon;
revoke all on function public.mc_schedule_multiplication_notifications() from public,anon,authenticated;
revoke all on function public.mc_finalize_hourly_multiplication_results() from public,anon,authenticated;
grant execute on function public.mc_get_multiplication_settings() to authenticated;
grant execute on function public.mc_update_multiplication_settings(boolean,integer,integer,integer,integer,integer,integer,integer) to authenticated;
grant execute on function public.mc_get_multiplication_activity() to authenticated;
grant execute on function public.mc_submit_multiplication_session_answer(uuid,integer) to authenticated;
grant execute on function public.mc_advance_multiplication_session(uuid) to authenticated;
grant execute on function public.mc_cancel_hourly_multiplication_session(uuid) to authenticated;
grant execute on function public.mc_get_my_hourly_multiplication_leaderboard(timestamptz) to authenticated;
grant execute on function public.mc_schedule_multiplication_notifications() to service_role;
grant execute on function public.mc_finalize_hourly_multiplication_results() to service_role;

do $$
begin
  if exists(select 1 from cron.job where jobname='mc-multiplication-notifications') then
    perform cron.unschedule('mc-multiplication-notifications');
  end if;
  if exists(select 1 from cron.job where jobname='mc-multiplication-hourly-results') then
    perform cron.unschedule('mc-multiplication-hourly-results');
  end if;
  perform cron.schedule('mc-multiplication-notifications','* * * * *',
    'select public.mc_schedule_multiplication_notifications()');
  perform cron.schedule('mc-multiplication-hourly-results','0 * * * *',
    'select public.mc_finalize_hourly_multiplication_results()');
end;
$$;
