-- Fixed Mathematics Clinic multiplication timetable and male-voice read-aloud support.
-- All scheduling uses Africa/Lagos time. The client polls this RPC while the learner is available.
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
  v_account.academic_level:=coalesce(v_account.academic_level,1);
  select * into v_settings from public.mc_app_settings where id=true;
  if not coalesce(v_settings.multiplication_enabled,true) then return jsonb_build_object('available',false); end if;

  v_local:=now() at time zone 'Africa/Lagos';
  v_hour:=date_trunc('hour',v_local) at time zone 'Africa/Lagos';
  v_minute:=extract(minute from v_local)::integer;
  v_hour_of_day:=extract(hour from v_local)::integer;
  -- The timetable runs only from 15:00 through 21:59 Nigeria time.
  if v_hour_of_day<15 or v_hour_of_day>=22 then
    return jsonb_build_object('available',false,'reason','outside_activity_hours');
  end if;
  update public.mc_multiplication_sessions
    set status='missed'
    where user_id=v_user and status='started' and expires_at<=now();

  select * into v_session from public.mc_multiplication_sessions
    where user_id=v_user and status='started' and expires_at>now()
      and (activity_type='hourly_challenge' or v_minute<v_settings.multiplication_competition_minute)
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
  if v_minute between 30 and 31 then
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

  -- Resume a paused personal session after the hourly challenge is completed or cancelled.
  select * into v_session from public.mc_multiplication_sessions
    where user_id=v_user and activity_type='progressive' and status='started' and expires_at>now()
    order by created_at limit 1;
  if found then
    return jsonb_build_object('available',true,'activity_type','progressive','session_id',v_session.id,
      'table_number',v_session.table_number,'questions',v_session.questions,'question_index',v_session.question_index,
      'correct_count',v_session.correct_count,'awaiting_next',v_session.awaiting_next,
      'seconds_per_question',case v_session.academic_level when 1 then v_settings.multiplication_level1_seconds
        when 2 then v_settings.multiplication_level2_seconds else v_settings.multiplication_level3_seconds end,
      'expires_at',v_session.expires_at);
  end if;

  -- Two fixed personal progressive sessions per hour.
  -- Slot 0 opens at :00; :15 is a fallback only when :00 was missed.
  -- Slot 1 opens at :50. The hourly challenge has priority at :30.
  for v_slot in 0..1 loop
    if (
      (v_slot=0 and (
        v_minute between 0 and 1
        or (v_minute between 15 and 16 and not exists (
          select 1 from public.mc_multiplication_sessions p
          where p.user_id=v_user and p.activity_type='progressive'
            and p.local_hour=v_hour and p.slot=0
        ))
      ))
      or (v_slot=1 and v_minute between 50 and 51)
    ) then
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
