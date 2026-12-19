create or replace function public.mc_ttt_respond_to_alarm(p_day smallint,p_hour smallint,p_due_date date,p_response text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_slot public.mc_ttt_slots;v_existing public.mc_ttt_alarm_responses;v_task text;v_name text;v_parent record;v_points integer;v_today date;v_updated integer;
begin
 if v_user is null then raise exception 'Sign in required';end if;
 if p_response not in ('yes','no') then raise exception 'Choose Yes or No.';end if;
 v_today:=(now() at time zone 'Africa/Lagos')::date;
 if p_due_date>v_today or p_due_date<v_today-7 or extract(dow from p_due_date)::smallint<>p_day then raise exception 'This TTT reminder is not due or has expired.';end if;
 select * into v_slot from public.mc_ttt_slots where user_id=v_user and day_of_week=p_day and hour_of_day=p_hour and enabled;
 if not found then raise exception 'This TTT task is no longer scheduled.';end if;
 v_task:=v_slot.activity||case when v_slot.subject is not null then ' · '||v_slot.subject else '' end;
 select * into v_existing from public.mc_ttt_alarm_responses where user_id=v_user and day_of_week=p_day and hour_of_day=p_hour and due_date=p_due_date;
 if found then raise exception 'You have already submitted your answer for this task.';end if;
 v_points:=case when p_response='yes' then 1 else 0 end;
 insert into public.mc_ttt_alarm_responses(user_id,day_of_week,hour_of_day,due_date,task_snapshot,response,points) values(v_user,p_day,p_hour,p_due_date,v_task,p_response,v_points);
 if p_response='yes' then update public.mc_ttt_slots set completed_at=now(),updated_at=now() where user_id=v_user and day_of_week=p_day and hour_of_day=p_hour;end if;
 update public.mc_notifications set body='You selected '||case when p_response='yes' then 'Yes — task completed.' else 'No — task not completed.' end||' Task: '||v_task||'. '||v_points::text||' point(s) awarded.',
  payload=payload||jsonb_build_object('response',p_response,'points',v_points,'responded',true,'responded_at',now()),read_at=coalesce(read_at,now())
 where user_id=v_user and category='ttt' and payload->>'kind'='ttt_alarm' and payload->>'day'=p_day::text and payload->>'hour'=p_hour::text and payload->>'due_date'=p_due_date::text;
 get diagnostics v_updated=row_count;
 if v_updated=0 then
  insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
  values(v_user,'ttt','TTT response saved','You selected '||case when p_response='yes' then 'Yes — task completed.' else 'No — task not completed.' end||' Task: '||v_task||'. '||v_points::text||' point(s) awarded.',
   jsonb_build_object('type','ttt_alarm_response','task',v_task,'response',p_response,'points',v_points,'due_date',p_due_date,'responded',true),now(),
   'ttt-response-self:'||v_user::text||':'||p_day::text||':'||p_hour::text||':'||p_due_date::text)
  on conflict(idempotency_key) where idempotency_key is not null do nothing;
 end if;
 select a.full_name into v_name from public.mc_clinic_auth_identities i join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id where i.user_id=v_user limit 1;
 for v_parent in
  select parent_identity.user_id as parent_user_id from public.mc_clinic_auth_identities child_identity
  join public.mc_parent_child_links link on link.child_clinic_id=child_identity.clinic_id
  join public.mc_clinic_auth_identities parent_identity on parent_identity.clinic_id=link.parent_clinic_id
  join public.mc_clinic_accounts parent_account on parent_account.clinic_id=parent_identity.clinic_id and parent_account.account_role='parent' and parent_account.account_status='active'
  where child_identity.user_id=v_user
 loop
  insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
  values(v_parent.parent_user_id,'ttt','TTT task response',coalesce(v_name,'Your child')||case when p_response='yes' then ' says the task was completed: ' else ' says the task was not completed: ' end||v_task||'.',
   jsonb_build_object('type','ttt_alarm_response','child_user_id',v_user,'child_name',v_name,'task',v_task,'response',p_response,'points',v_points,'due_date',p_due_date),
   now(),'ttt-response:'||v_user::text||':'||p_day::text||':'||p_hour::text||':'||p_due_date::text)
  on conflict(idempotency_key) where idempotency_key is not null do nothing;
 end loop;
 return jsonb_build_object('ok',true,'response',p_response,'points',v_points,'task',v_task);
end $$;
revoke all on function public.mc_ttt_respond_to_alarm(smallint,smallint,date,text) from public,anon;
grant execute on function public.mc_ttt_respond_to_alarm(smallint,smallint,date,text) to authenticated;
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
 update public.mc_notifications set body='Alarm snoozed. 0 points earned. Your task is still due: '||v_task||'.',
  payload=payload||jsonb_build_object('snoozed',true,'snooze_count',v_count,'points',0)
 where user_id=v_user and category='ttt' and payload->>'kind'='ttt_alarm' and payload->>'day'=p_day::text and payload->>'hour'=p_hour::text and payload->>'due_date'=p_due_date::text;
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
 values(v_user,'ttt','Alarm snoozed','Alarm snoozed. 0 points earned. Your task is still due: '||v_task||'.',
  jsonb_build_object('type','ttt_alarm_snoozed','task',v_task,'snooze_count',v_count,'day',p_day,'hour',p_hour,'due_date',p_due_date,'points',0),
  now(),'ttt-snoozed:'||v_user::text||':'||p_day::text||':'||p_hour::text||':'||p_due_date::text||':'||v_count::text);
 return jsonb_build_object('ok',true,'snooze_count',v_count,'task',v_task,'points',0);
end $$;
revoke all on function public.mc_ttt_snooze_alarm(smallint,smallint,date) from public,anon;
grant execute on function public.mc_ttt_snooze_alarm(smallint,smallint,date) to authenticated;