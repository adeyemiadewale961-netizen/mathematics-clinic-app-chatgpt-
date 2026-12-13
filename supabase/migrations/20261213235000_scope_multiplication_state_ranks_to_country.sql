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
      row_number() over(partition by s.country,s.state order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) state_rank,
      row_number() over(partition by s.country order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) national_rank
    from public.mc_multiplication_sessions s
    where s.activity_type='hourly_challenge' and s.local_hour=v_hour and s.status='completed'
  )
  select max(state_rank) filter(where user_id=v_user),max(national_rank) filter(where user_id=v_user),
    count(*) filter(where state=v_state and country=v_country),count(*) filter(where country=v_country)
  into v_state_rank,v_national_rank,v_state_total,v_national_total from ranked;
  with ranked as (
    select s.user_id,a.full_name,s.state,s.correct_count,s.total_elapsed_ms,
      row_number() over(partition by s.country,s.state order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) state_rank,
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

create or replace function public.mc_finalize_hourly_multiplication_results()
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_hour timestamptz:=date_trunc('hour',(now() at time zone 'Africa/Lagos')) at time zone 'Africa/Lagos'-interval '1 hour';
  v_count integer;
begin
  with ranked as (
    select s.*,row_number() over(partition by s.country,s.state order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) state_rank,
      count(*) over(partition by s.country,s.state) state_total,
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
