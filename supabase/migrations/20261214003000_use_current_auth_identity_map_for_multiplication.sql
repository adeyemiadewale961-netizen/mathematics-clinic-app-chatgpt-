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
  from public.mc_clinic_auth_identities l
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

  -- Two personal progressive sessions are assigned to separate random windows per hour.
  if v_settings.multiplication_progressive_per_hour>0 then
  for v_slot in 0..(v_settings.multiplication_progressive_per_hour-1) loop
    v_segment:=floor(59::numeric/greatest(1,v_settings.multiplication_progressive_per_hour))::integer;
    v_target:=v_slot*v_segment + mod(abs(hashtextextended(v_user::text||v_hour::text||v_slot::text,0)),greatest(1,v_segment))::integer;
    if v_target>=30 then v_target:=v_target+1; end if;
    if v_minute between v_target and least(59,v_target+1)
      or exists (
        select 1 from public.mc_notifications n
        where n.user_id=v_user
          and n.idempotency_key='multiplication-progressive:'||v_user::text||':'||v_hour::text||':'||v_slot::text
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
  end if;
  return jsonb_build_object('available',false);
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
    from public.mc_clinic_auth_identities l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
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
    from public.mc_clinic_auth_identities l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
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

create or replace function public.mc_get_my_hourly_multiplication_leaderboard(p_hour_start timestamptz default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_user uuid:=auth.uid();
  v_hour timestamptz;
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
  if p_hour_start is not null then
    v_hour:=p_hour_start;
  else
    select local_hour into v_hour from public.mc_multiplication_sessions
      where user_id=v_user and activity_type='hourly_challenge' and status='completed'
      order by local_hour desc limit 1;
  end if;
  if v_hour is null then return jsonb_build_object('available',false); end if;
  select * into v_session from public.mc_multiplication_sessions
    where user_id=v_user and activity_type='hourly_challenge' and local_hour=v_hour and status='completed';
  if not found then return jsonb_build_object('available',false); end if;
  v_state:=v_session.state; v_country:=v_session.country;
  with ranked as (
    select s.user_id,s.state,s.country,s.correct_count,s.total_elapsed_ms,
      row_number() over(partition by s.country,s.state order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) state_rank,
      row_number() over(partition by s.country order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) national_rank
    from public.mc_multiplication_sessions s
    where s.activity_type='hourly_challenge' and s.local_hour=v_hour and s.status='completed'
  )
  select max(state_rank) filter(where user_id=v_user),max(national_rank) filter(where user_id=v_user),
    count(*) filter(where state=v_state and country=v_country),count(*) filter(where country=v_country)
  into v_state_rank,v_national_rank,v_state_total,v_national_total from ranked;
  with ranked as (
    select s.user_id,a.full_name,s.state,s.country,s.correct_count,s.total_elapsed_ms,
      row_number() over(partition by s.country,s.state order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) state_rank,
      row_number() over(partition by s.country order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) national_rank
    from public.mc_multiplication_sessions s
    join public.mc_clinic_auth_identities l on l.user_id=s.user_id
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
