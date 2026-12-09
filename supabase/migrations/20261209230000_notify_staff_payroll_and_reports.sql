-- Notify the Director when a scheduled payroll draft is ready and notify managers when staff reports are submitted.
create or replace function public.mc_generate_scheduled_payroll_drafts()
returns integer language plpgsql security definer set search_path='' as $$
declare
 v_today date:=(now() at time zone 'Africa/Lagos')::date;
 v_period_start date:=(date_trunc('month',v_today::timestamp)-interval '1 month')::date;
 v_period_end date:=(date_trunc('month',v_today::timestamp)-interval '1 day')::date;
 v_schedule record;v_run_id uuid;v_gross bigint;v_tax bigint;v_count integer;v_created integer:=0;
begin
 for v_schedule in select * from public.mc_payroll_schedules where enabled and day_of_month=extract(day from v_today)::integer order by created_at loop
  perform pg_advisory_xact_lock(hashtext(v_schedule.id::text||':'||v_period_start::text));
  if exists(select 1 from public.mc_payroll_schedule_executions where schedule_id=v_schedule.id and period_start=v_period_start) then continue; end if;
  select count(*)::integer,coalesce(sum(monthly_salary_kobo),0)::bigint into v_count,v_gross
   from public.mc_employee_profiles where employment_type='in_house_salaried' and employment_status='active' and monthly_salary_kobo is not null
    and (v_schedule.scope_mode='all' or department_key=v_schedule.department_key);
  if v_count=0 then
   insert into public.mc_payroll_schedule_executions(schedule_id,period_start,period_end) values(v_schedule.id,v_period_start,v_period_end);
   continue;
  end if;
  v_tax:=round(v_gross*v_schedule.tax_rate/100.0)::bigint;
  insert into public.mc_payroll_runs(period_start,period_end,scope_mode,department_key,status,employee_count,gross_total_kobo,tax_total_kobo,net_total_kobo,tax_rate,created_by)
   values(v_period_start,v_period_end,v_schedule.scope_mode,v_schedule.department_key,'awaiting_approval',v_count,v_gross,v_tax,v_gross-v_tax,v_schedule.tax_rate,v_schedule.created_by) returning id into v_run_id;
  insert into public.mc_payroll_items(payroll_run_id,employee_user_id,department_key,level_code,gross_kobo,tax_kobo,net_kobo,status,failure_reason)
   select v_run_id,e.user_id,e.department_key,e.level_code,e.monthly_salary_kobo,round(e.monthly_salary_kobo*v_schedule.tax_rate/100.0)::bigint,
    e.monthly_salary_kobo-round(e.monthly_salary_kobo*v_schedule.tax_rate/100.0)::bigint,
    case when e.paystack_recipient_code is null then 'skipped' else 'pending' end,
    case when e.paystack_recipient_code is null then 'Bank beneficiary has not been registered.' else null end
   from public.mc_employee_profiles e where e.employment_type='in_house_salaried' and e.employment_status='active'
    and e.monthly_salary_kobo is not null and (v_schedule.scope_mode='all' or e.department_key=v_schedule.department_key);
  insert into public.mc_payroll_schedule_executions(schedule_id,period_start,period_end,payroll_run_id) values(v_schedule.id,v_period_start,v_period_end,v_run_id);
  insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details)
   values(v_schedule.created_by,'scheduled_payroll_draft_created','payroll_run',v_run_id,
    jsonb_build_object('schedule_id',v_schedule.id,'employee_count',v_count,'gross_total_kobo',v_gross,'tax_total_kobo',v_tax,'net_total_kobo',v_gross-v_tax,'approval_required',true));
  insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,sent_at,idempotency_key)
   values(v_schedule.created_by,'finance','Monthly payroll draft is ready',
    'Your scheduled monthly payroll has been prepared. Review the employees and approve or decline the payment in Director → Payroll.',
    jsonb_build_object('payroll_run_id',v_run_id,'period_start',v_period_start,'period_end',v_period_end,'net_total_kobo',v_gross-v_tax),
    now(),now(),'scheduled-payroll:'||v_run_id::text);
  v_created:=v_created+1;
 end loop;
 return v_created;
end $$;
revoke all on function public.mc_generate_scheduled_payroll_drafts() from public,anon,authenticated;
create or replace function public.mc_generate_monthly_department_reports()
returns integer language plpgsql security definer set search_path='' as $$
declare
 v_today date:=(now() at time zone 'Africa/Lagos')::date;
 v_start date:=(date_trunc('month',v_today::timestamp)-interval '1 month')::date;
 v_end date:=(date_trunc('month',v_today::timestamp)-interval '1 day')::date;
 v_employee record;v_director uuid;v_total integer;v_completed integer;v_late integer;v_overdue integer;v_created integer:=0;
begin
 if extract(day from v_today)::integer<>1 then return 0; end if;
 select user_id into v_director from public.user_roles where role='director' and branch_id is null order by created_at limit 1;
 for v_employee in select e.user_id,e.department_key,e.manager_user_id from public.mc_employee_profiles e
  where e.employment_type='in_house_salaried' and e.employment_status in ('active','on_leave') loop
  select count(*)::integer,count(*) filter(where t.status='completed')::integer,
   count(*) filter(where t.status='completed' and t.due_at is not null and t.completed_at>t.due_at)::integer,
   count(*) filter(where t.due_at is not null and t.due_at<v_end::timestamptz and (t.status<>'completed' or t.completed_at>t.due_at))::integer
   into v_total,v_completed,v_late,v_overdue from public.mc_director_tasks t
   where t.assigned_to=v_employee.user_id and t.created_at>=v_start::timestamptz and t.created_at<(v_end+1)::timestamptz;
  insert into public.mc_department_monthly_reports(department_key,period_start,period_end,submitted_by,submitted_to,report_status,auto_metrics,submitted_at)
   values(v_employee.department_key,v_start,v_end,v_employee.user_id,coalesce(v_employee.manager_user_id,v_director),'submitted',
    jsonb_build_object('tasks_assigned',v_total,'tasks_completed',v_completed,'tasks_completed_late',v_late,'tasks_overdue_or_missed',v_overdue,
     'completion_rate_percent',case when v_total=0 then 0 else round(v_completed*100.0/v_total,1) end,'generated_automatically',true),now())
   on conflict(department_key,period_start,period_end,submitted_by) do nothing;
  if found then
   insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,sent_at,idempotency_key)
    values(coalesce(v_employee.manager_user_id,v_director),'staff_report','Monthly department report received',
     'An automatically generated staff task report is ready for your monthly department review.',
     jsonb_build_object('department_key',v_employee.department_key,'period_start',v_start,'period_end',v_end,'staff_user_id',v_employee.user_id),
     now(),now(),'staff-report:'||v_employee.user_id::text||':'||v_start::text);
   v_created:=v_created+1;
  end if;
 end loop;
 return v_created;
end $$;
revoke all on function public.mc_generate_monthly_department_reports() from public,anon,authenticated;
