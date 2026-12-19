create or replace function public.mc_ttt_enqueue_due_notifications()
returns integer language plpgsql security definer set search_path=''
as $$
declare v_added integer:=0;
begin
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
 select u.user_id,'ttt','Mathematics Clinic · TTT reminder',
  'It is time for '||s.activity||case when s.subject is not null then ' · '||s.subject else '' end||'.'||case when nullif(s.notes,'') is not null then ' Target: '||s.notes||'.' else '' end||' Were you able to complete this task? Choose Yes, No or Snooze.',
  jsonb_build_object('kind','ttt_alarm','type','ttt_alarm','activity',s.activity,'subject',s.subject,'target',s.notes,'day',u.day_of_week,'hour',u.hour_of_day,'due_date',u.due_date,'read_aloud',not u.quiet_school_hours,'ask_question',true,'response_choices',jsonb_build_array('Yes','No','Snooze'),'quiet_school_hours',u.quiet_school_hours,'ring_after_seconds',case when u.quiet_school_hours then null else 120 end,'ring_seconds',case when u.quiet_school_hours then 0 else 120 end,'vibrate',not u.quiet_school_hours,'silent',u.quiet_school_hours),
  now(),'ttt-hourly:'||u.user_id::text||':'||u.day_of_week::text||':'||u.hour_of_day::text||':'||u.due_date::text
 from (
  select distinct base.user_id,base.timezone,
   extract(dow from (now() at time zone coalesce(base.timezone,'Africa/Lagos')))::smallint as day_of_week,
   extract(hour from (now() at time zone coalesce(base.timezone,'Africa/Lagos')))::smallint as hour_of_day,
   (now() at time zone coalesce(base.timezone,'Africa/Lagos'))::date as due_date,
   ((extract(dow from (now() at time zone coalesce(base.timezone,'Africa/Lagos')))::smallint between 1 and 3 and extract(hour from (now() at time zone coalesce(base.timezone,'Africa/Lagos')))::smallint between 8 and 14)
    or (extract(dow from (now() at time zone coalesce(base.timezone,'Africa/Lagos')))::smallint=5 and extract(hour from (now() at time zone coalesce(base.timezone,'Africa/Lagos')))::smallint between 8 and 12)) as quiet_school_hours
  from public.mc_ttt_slots base where base.enabled
 ) u
 join public.mc_ttt_slots s on s.user_id=u.user_id and s.day_of_week=u.day_of_week and s.hour_of_day=u.hour_of_day and s.enabled and lower(s.activity)<>'free time' and length(trim(s.activity))>0
 where u.hour_of_day between 6 and 22 and extract(minute from (now() at time zone coalesce(u.timezone,'Africa/Lagos')))::smallint=0
 on conflict(idempotency_key) where idempotency_key is not null do nothing;
 get diagnostics v_added=row_count;return v_added;
end $$;
revoke all on function public.mc_ttt_enqueue_due_notifications() from public,anon,authenticated;
grant execute on function public.mc_ttt_enqueue_due_notifications() to service_role;
create or replace function public.mc_ttt_enqueue_missed_notifications()
returns integer language plpgsql security definer set search_path=''
as $$
declare v_count integer;
begin
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
 select reminder.user_id,'ttt_missed','Missed Mathematics Clinic alarm','You did not submit a Yes or No response for your TTT task: '||coalesce(reminder.payload->>'activity','scheduled task')||case when nullif(reminder.payload->>'subject','') is not null then ' · '||(reminder.payload->>'subject') else '' end||'.',
  jsonb_build_object('kind','ttt_missed','type','ttt_missed','activity',reminder.payload->>'activity','subject',reminder.payload->>'subject','day',reminder.payload->>'day','hour',reminder.payload->>'hour','due_date',reminder.payload->>'due_date','original_notification_id',reminder.id),now(),'ttt-missed:'||reminder.id::text
 from public.mc_notifications reminder
 join public.mc_ttt_slots slot on slot.user_id=reminder.user_id and slot.day_of_week=(reminder.payload->>'day')::smallint and slot.hour_of_day=(reminder.payload->>'hour')::smallint
 left join public.mc_ttt_alarm_snoozes snooze on snooze.user_id=reminder.user_id and snooze.day_of_week=slot.day_of_week and snooze.hour_of_day=slot.hour_of_day and snooze.due_date=(reminder.payload->>'due_date')::date
 where reminder.category='ttt' and reminder.payload->>'kind'='ttt_alarm' and slot.enabled and lower(slot.activity)<>'free time'
  and not ((slot.day_of_week between 1 and 3 and slot.hour_of_day between 8 and 14) or (slot.day_of_week=5 and slot.hour_of_day between 8 and 12))
  and not exists(select 1 from public.mc_ttt_alarm_responses response where response.user_id=reminder.user_id and response.day_of_week=slot.day_of_week and response.hour_of_day=slot.hour_of_day and response.due_date=(reminder.payload->>'due_date')::date)
  and now()>=case when coalesce(snooze.snooze_count,0)>0 then snooze.updated_at+interval '7 minutes' else reminder.created_at+interval '4 minutes' end
 on conflict(idempotency_key) where idempotency_key is not null do nothing;
 get diagnostics v_count=row_count;return v_count;
end $$;
revoke all on function public.mc_ttt_enqueue_missed_notifications() from public,anon,authenticated;
grant execute on function public.mc_ttt_enqueue_missed_notifications() to service_role;