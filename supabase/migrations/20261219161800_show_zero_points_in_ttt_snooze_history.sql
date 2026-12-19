create or replace function public.mc_ttt_snooze_alarm(p_day smallint,p_hour smallint,p_due_date date)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_slot public.mc_ttt_slots;v_count smallint;v_task text;v_today date;
begin
 if v_user is null then raise exception 'Sign in required';end if;
 v_today:=(now() at time zone 'Africa/Lagos')::date;
 if p_due_date>v_today or p_due_date<v_today-7 or extract(dow from p_due_date)::smallint<>p_day then raise exception 'This TTT reminder is not due or has expired.';end if;
 select * into v_slot from public.mc_ttt_slots where user_id=v_user and day_of_week=p_day and hour_of_day=p_hour and enabled;
 if not found then raise exception 'This TTT task is no longer scheduled.';end if;
 v_task:=v_slot.activity||case when v_slot.subject is not null then ' · '||v_slot.subject else '' end;
 insert into public.mc_ttt_alarm_snoozes(user_id,day_of_week,hour_of_day,due_date,snooze_count,updated_at) values(v_user,p_day,p_hour,p_due_date,1,now())
 on conflict(user_id,day_of_week,hour_of_day,due_date) do update set snooze_count=public.mc_ttt_alarm_snoozes.snooze_count+1,updated_at=now()
 where public.mc_ttt_alarm_snoozes.snooze_count<3 returning snooze_count into v_count;
 if v_count is null then raise exception 'You have used all three snoozes for this task.';end if;
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
 values(v_user,'ttt','Alarm snoozed','Alarm snoozed. 0 points earned. Your task is still due: '||v_task||'.',
 jsonb_build_object('type','ttt_alarm_snoozed','task',v_task,'snooze_count',v_count,'day',p_day,'hour',p_hour,'due_date',p_due_date,'points',0),now(),
 'ttt-snoozed:'||v_user::text||':'||p_day::text||':'||p_hour::text||':'||p_due_date::text||':'||v_count::text);
 return jsonb_build_object('ok',true,'snooze_count',v_count,'task',v_task,'points',0);
end $$;
revoke all on function public.mc_ttt_snooze_alarm(smallint,smallint,date) from public,anon;
grant execute on function public.mc_ttt_snooze_alarm(smallint,smallint,date) to authenticated;