create or replace function public.mc_finalize_hourly_multiplication_results()
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_current_hour timestamptz:=date_trunc('hour',(now() at time zone 'Africa/Lagos')) at time zone 'Africa/Lagos';
  v_count integer:=0;
begin
  with ranked as (
    select s.*,
      row_number() over(partition by s.local_hour,s.country,s.state
        order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) state_rank,
      count(*) over(partition by s.local_hour,s.country,s.state) state_total,
      row_number() over(partition by s.local_hour,s.country
        order by s.correct_count desc,s.total_elapsed_ms asc,s.completed_at asc) national_rank,
      count(*) over(partition by s.local_hour,s.country) national_total
    from public.mc_multiplication_sessions s
    where s.activity_type='hourly_challenge' and s.status='completed'
      and s.local_hour>=v_current_hour-interval '7 days'
      and s.local_hour<v_current_hour
  )
  insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
  select r.user_id,'multiplication','Your hourly multiplication result',
    'You scored '||r.correct_count||'/'||jsonb_array_length(r.questions)||
      case when r.table_number is null then ' in the multiplication challenge. ' else
        ' in multiplication table '||r.table_number||'. ' end||
      'State rank: #'||r.state_rank||' of '||r.state_total||
      '. National rank: #'||r.national_rank||' of '||r.national_total||'.',
    jsonb_build_object('type','multiplication_result','hour_start',r.local_hour,
      'score',r.correct_count,'total',jsonb_array_length(r.questions),'table_number',r.table_number,
      'state_rank',r.state_rank,'state_total',r.state_total,
      'national_rank',r.national_rank,'national_total',r.national_total),
    now(),'multiplication-result:'||r.user_id::text||':'||r.local_hour::text
  from ranked r
  where not exists (
    select 1 from public.mc_notifications n
    where n.idempotency_key='multiplication-result:'||r.user_id::text||':'||r.local_hour::text
  )
  on conflict(idempotency_key) do nothing;
  get diagnostics v_count=row_count;
  return v_count;
end;
$$;