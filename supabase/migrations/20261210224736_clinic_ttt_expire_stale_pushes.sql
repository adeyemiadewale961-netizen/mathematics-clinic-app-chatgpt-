-- Drop stale TTT push items when the OneSignal dispatcher is unavailable.
-- This prevents old hourly reminders being delivered in a burst after secrets are configured.
create or replace function public.mc_ttt_enqueue_due_notifications()
returns integer language plpgsql security definer set search_path=''
as $$
declare v_count integer;
begin
 delete from public.mc_notifications
 where category='ttt' and push_sent_at is null and scheduled_for < now() - interval '5 minutes';
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
 select s.user_id,'ttt','Time for your TTT task',
 'It is time to '||s.activity||case when s.subject is not null then ' '||s.subject else '' end||'.',
 jsonb_build_object('kind','ttt_alarm','activity',s.activity,'subject',s.subject,'day',s.day_of_week,'hour',s.hour_of_day,'read_aloud',true),
 now(),'ttt:'||s.user_id::text||':'||s.day_of_week::text||':'||s.hour_of_day::text||':'||(now() at time zone coalesce(s.timezone,'Africa/Lagos'))::date::text
 from public.mc_ttt_slots s where s.enabled and lower(s.activity)<>'free time'
 and extract(dow from (now() at time zone coalesce(s.timezone,'Africa/Lagos')))::smallint=s.day_of_week
 and extract(hour from (now() at time zone coalesce(s.timezone,'Africa/Lagos')))::smallint=s.hour_of_day
 and extract(minute from (now() at time zone coalesce(s.timezone,'Africa/Lagos')))::smallint=0
 on conflict(idempotency_key) where idempotency_key is not null do nothing;
 get diagnostics v_count=row_count; return v_count;
end; $$;
revoke all on function public.mc_ttt_enqueue_due_notifications() from public,anon,authenticated;
grant execute on function public.mc_ttt_enqueue_due_notifications() to service_role;
