create table if not exists public.mc_ttt_alarm_snoozes(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 day_of_week smallint not null check(day_of_week between 0 and 6),
 hour_of_day smallint not null check(hour_of_day between 0 and 23),
 due_date date not null,
 snooze_count smallint not null default 0 check(snooze_count between 0 and 3),
 updated_at timestamptz not null default now(),
 unique(user_id,day_of_week,hour_of_day,due_date)
);
alter table public.mc_ttt_alarm_snoozes enable row level security;
revoke all on public.mc_ttt_alarm_snoozes from public,anon,authenticated;
grant select on public.mc_ttt_alarm_snoozes to authenticated;
drop policy if exists "Learners and linked parents read TTT snoozes" on public.mc_ttt_alarm_snoozes;
create policy "Learners and linked parents read TTT snoozes"
on public.mc_ttt_alarm_snoozes for select to authenticated
using (
 user_id=(select auth.uid())
 or exists (
  select 1 from public.mc_clinic_auth_identities pi
  join public.mc_clinic_accounts pa on pa.clinic_id=pi.clinic_id and pa.account_role='parent' and pa.account_status='active'
  join public.mc_parent_child_links l on l.parent_clinic_id=pi.clinic_id
  join public.mc_clinic_auth_identities ci on ci.clinic_id=l.child_clinic_id
  where pi.user_id=(select auth.uid()) and ci.user_id=mc_ttt_alarm_snoozes.user_id
 )
);
create or replace function public.mc_ttt_snooze_alarm(p_day smallint,p_hour smallint,p_due_date date)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid(); v_slot public.mc_ttt_slots; v_count smallint; v_task text;
begin
 if v_user is null then raise exception 'Sign in required'; end if;
 select * into v_slot from public.mc_ttt_slots where user_id=v_user and day_of_week=p_day and hour_of_day=p_hour and enabled;
 if not found then raise exception 'This TTT task is no longer scheduled.'; end if;
 v_task:=v_slot.activity||case when v_slot.subject is not null then ' · '||v_slot.subject else '' end;
 insert into public.mc_ttt_alarm_snoozes(user_id,day_of_week,hour_of_day,due_date,snooze_count,updated_at)
 values(v_user,p_day,p_hour,p_due_date,1,now())
 on conflict(user_id,day_of_week,hour_of_day,due_date) do update
 set snooze_count=public.mc_ttt_alarm_snoozes.snooze_count+1,updated_at=now()
 where public.mc_ttt_alarm_snoozes.snooze_count<3
 returning snooze_count into v_count;
 if v_count is null then raise exception 'You have used all three snoozes for this task.'; end if;
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
 values(v_user,'ttt','Alarm snoozed','Alarm snoozed. Your task is still due: '||v_task||'.',
 jsonb_build_object('type','ttt_alarm_snoozed','task',v_task,'snooze_count',v_count,'day',p_day,'hour',p_hour,'due_date',p_due_date),
 now(),'ttt-snoozed:'||v_user::text||':'||p_day::text||':'||p_hour::text||':'||p_due_date::text||':'||v_count::text);
 return jsonb_build_object('ok',true,'snooze_count',v_count,'task',v_task,'points',0);
end $$;
revoke all on function public.mc_ttt_snooze_alarm(smallint,smallint,date) from public,anon;
grant execute on function public.mc_ttt_snooze_alarm(smallint,smallint,date) to authenticated;