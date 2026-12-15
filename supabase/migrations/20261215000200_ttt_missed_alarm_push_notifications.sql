create or replace function public.mc_ttt_enqueue_missed_notifications()
returns integer
language plpgsql
security definer
set search_path=''
as $$
declare v_count integer;
begin
  insert into public.mc_notifications(
    user_id,category,title,body,payload,scheduled_for,idempotency_key
  )
  select
    reminder.user_id,
    'ttt_missed',
    'Missed Mathematics Clinic alarm',
    'You missed your scheduled TTT task: ' ||
      coalesce(reminder.payload->>'activity','scheduled task') ||
      case when nullif(reminder.payload->>'subject','') is not null
        then ' · ' || (reminder.payload->>'subject') else '' end || '.',
    jsonb_build_object(
      'kind','ttt_missed',
      'activity',reminder.payload->>'activity',
      'subject',reminder.payload->>'subject',
      'day',reminder.payload->>'day',
      'hour',reminder.payload->>'hour',
      'original_notification_id',reminder.id
    ),
    now(),
    'ttt-missed:' || reminder.id::text
  from public.mc_notifications reminder
  join public.mc_ttt_slots slot
    on slot.user_id=reminder.user_id
   and slot.day_of_week=(reminder.payload->>'day')::smallint
   and slot.hour_of_day=(reminder.payload->>'hour')::smallint
  where reminder.category='ttt'
    and reminder.payload->>'kind'='ttt_alarm'
    and reminder.created_at <= now()-interval '2 minutes'
    and reminder.created_at > now()-interval '3 minutes'
    and slot.enabled
    and lower(slot.activity)<>'free time'
    and (
      slot.completed_at is null
      or slot.completed_at < (
        date_trunc('day', reminder.created_at at time zone coalesce(slot.timezone,'Africa/Lagos'))
        at time zone coalesce(slot.timezone,'Africa/Lagos')
      )
    )
  on conflict(idempotency_key) where idempotency_key is not null do nothing;

  get diagnostics v_count=row_count;
  return v_count;
end;
$$;

revoke all on function public.mc_ttt_enqueue_missed_notifications() from public,anon,authenticated;
grant execute on function public.mc_ttt_enqueue_missed_notifications() to service_role;

do $$
begin
  if exists(select 1 from cron.job where jobname='mc-ttt-missed-notification-enqueue') then
    perform cron.unschedule('mc-ttt-missed-notification-enqueue');
  end if;
  perform cron.schedule(
    'mc-ttt-missed-notification-enqueue',
    '* * * * *',
    'select public.mc_ttt_enqueue_missed_notifications();'
  );
end;
$$;