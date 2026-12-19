alter table public.mc_parent_tasks add column if not exists due_at timestamptz, add column if not exists reminder_sent_at timestamptz;
create index if not exists mc_parent_tasks_due_reminder_idx on public.mc_parent_tasks(due_at) where reminder_sent_at is null and completed_at is null;
create or replace function public.mc_enqueue_due_parent_task_notifications()
returns integer language plpgsql security definer set search_path=''
as $$
declare v_count integer;
begin
 with due as materialized (
  select t.id,t.title,t.due_at,t.parent_clinic_id,t.child_clinic_id,pa.full_name as parent_name,ca.full_name as child_name,pi.user_id as parent_user_id,ci.user_id as child_user_id
  from public.mc_parent_tasks t
  join public.mc_clinic_accounts pa on pa.clinic_id=t.parent_clinic_id
  join public.mc_clinic_accounts ca on ca.clinic_id=t.child_clinic_id
  left join public.mc_clinic_auth_identities pi on pi.clinic_id=t.parent_clinic_id
  left join public.mc_clinic_auth_identities ci on ci.clinic_id=t.child_clinic_id
  where t.due_at is not null and t.due_at<=now() and t.reminder_sent_at is null and t.completed_at is null
  for update of t skip locked
 ), notices as (
  insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
  select parent_user_id,'family','Parent task due','Remember you told '||child_name||' to '||title||'.',
   jsonb_build_object('type','parent_task_due','task_id',id,'child_name',child_name,'task',title,'due_at',due_at),now(),'parent-task-due-parent:'||id::text
  from due where parent_user_id is not null
  union all
  select child_user_id,'family','Task due from your parent','It is time to '||title||'. Your parent scheduled this task for now.',
   jsonb_build_object('type','parent_task_due','task_id',id,'parent_name',parent_name,'task',title,'due_at',due_at),now(),'parent-task-due-child:'||id::text
  from due where child_user_id is not null
  on conflict(idempotency_key) where idempotency_key is not null do nothing
  returning id
 )
 update public.mc_parent_tasks t set reminder_sent_at=now() from due where t.id=due.id;
 get diagnostics v_count=row_count; return v_count;
end $$;
revoke all on function public.mc_enqueue_due_parent_task_notifications() from public,anon,authenticated;
grant execute on function public.mc_enqueue_due_parent_task_notifications() to service_role;
do $$ begin
 if exists(select 1 from cron.job where jobname='mc-parent-task-due-reminders') then perform cron.unschedule('mc-parent-task-due-reminders'); end if;
 perform cron.schedule('mc-parent-task-due-reminders','* * * * *','select public.mc_enqueue_due_parent_task_notifications();');
end $$;