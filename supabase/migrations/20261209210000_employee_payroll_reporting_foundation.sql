-- Employee payroll, immutable task activity, department reporting and promotion foundation.
-- In-house salaried staff are explicitly excluded from coin earnings.
create table if not exists public.mc_employee_profiles (
  user_id uuid primary key references auth.users(id) on delete restrict,
  department_key text not null references public.mc_admin_departments(department_key),
  employment_type text not null default 'in_house_salaried' check (employment_type in ('in_house_salaried','external_teacher','contractor')),
  employment_status text not null default 'active' check (employment_status in ('active','on_leave','suspended','terminated')),
  manager_user_id uuid references auth.users(id) on delete set null,
  level_code text not null default 'level_1',
  monthly_salary_kobo bigint check (monthly_salary_kobo is null or monthly_salary_kobo >= 0),
  salary_currency text not null default 'NGN' check (salary_currency='NGN'),
  paystack_recipient_code text,
  verified_account_name text,
  bank_name text,
  bank_account_last4 text,
  hired_at date,
  qualification_summary text,
  coin_earning_enabled boolean not null default false,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mc_employee_salary_zero_coins check (employment_type <> 'in_house_salaried' or coin_earning_enabled=false)
);
create index if not exists mc_employee_profiles_department_idx on public.mc_employee_profiles(department_key,employment_status);
create index if not exists mc_employee_profiles_manager_idx on public.mc_employee_profiles(manager_user_id);
create table if not exists public.mc_employee_levels (
  level_code text primary key, display_name text not null, description text not null default '',
  minimum_service_months integer not null default 0 check(minimum_service_months>=0),
  minimum_completed_tasks integer not null default 0 check(minimum_completed_tasks>=0),
  minimum_qualification text,
  default_monthly_salary_kobo bigint check(default_monthly_salary_kobo is null or default_monthly_salary_kobo>=0),
  active boolean not null default true, sort_order integer not null default 0,
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
insert into public.mc_employee_levels(level_code,display_name,description,sort_order)
values ('level_1','Level 1','Entry employment level; salary and promotion criteria set by the Director.',1),
('level_2','Level 2','Intermediate employment level; salary and promotion criteria set by the Director.',2),
('level_3','Level 3','Senior employment level; salary and promotion criteria set by the Director.',3)
on conflict(level_code) do nothing;
create table if not exists public.mc_payroll_schedules (
  id uuid primary key default gen_random_uuid(), schedule_name text not null default 'Monthly staff payroll',
  frequency text not null default 'monthly' check(frequency='monthly'),
  day_of_month smallint not null default 25 check(day_of_month between 1 and 28),
  timezone text not null default 'Africa/Lagos', enabled boolean not null default false,
  require_director_approval boolean not null default true,
  scope_mode text not null default 'all' check(scope_mode in ('all','department')),
  department_key text references public.mc_admin_departments(department_key), next_run_at timestamptz,
  created_by uuid references auth.users(id), updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check((scope_mode='department' and department_key is not null) or (scope_mode='all' and department_key is null))
);
create unique index if not exists mc_payroll_schedules_single_active on public.mc_payroll_schedules(schedule_name);
create table if not exists public.mc_payroll_runs (
  id uuid primary key default gen_random_uuid(), period_start date not null, period_end date not null,
  scope_mode text not null check(scope_mode in ('all','department','individual')),
  department_key text references public.mc_admin_departments(department_key),
  requested_user_id uuid references auth.users(id),
  status text not null default 'draft' check(status in ('draft','awaiting_approval','approved','processing','paid','partial','failed','cancelled')),
  employee_count integer not null default 0, gross_total_kobo bigint not null default 0,
  tax_total_kobo bigint not null default 0, net_total_kobo bigint not null default 0,
  tax_rate numeric(5,2) not null default 0 check(tax_rate between 0 and 100),
  created_by uuid not null references auth.users(id), approved_by uuid references auth.users(id), approved_at timestamptz,
  processed_at timestamptz, completed_at timestamptz, approval_note text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check(period_end>=period_start),
  check((scope_mode='department' and department_key is not null) or scope_mode<>'department'),
  check((scope_mode='individual' and requested_user_id is not null) or scope_mode<>'individual')
);
create index if not exists mc_payroll_runs_period_idx on public.mc_payroll_runs(period_start desc,status);
create table if not exists public.mc_payroll_items (
  id uuid primary key default gen_random_uuid(), payroll_run_id uuid not null references public.mc_payroll_runs(id) on delete restrict,
  employee_user_id uuid not null references auth.users(id) on delete restrict,
  department_key text not null references public.mc_admin_departments(department_key),
  level_code text not null references public.mc_employee_levels(level_code),
  gross_kobo bigint not null check(gross_kobo>=0), tax_kobo bigint not null default 0 check(tax_kobo>=0),
  net_kobo bigint not null check(net_kobo>=0), currency text not null default 'NGN' check(currency='NGN'),
  status text not null default 'pending' check(status in ('pending','queued','success','failed','reversed','skipped')),
  paystack_reference text unique, paystack_transfer_code text, failure_reason text, paid_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(payroll_run_id,employee_user_id), check(tax_kobo<=gross_kobo and net_kobo=gross_kobo-tax_kobo)
);
create index if not exists mc_payroll_items_employee_idx on public.mc_payroll_items(employee_user_id,created_at desc);
create table if not exists public.mc_department_monthly_reports (
  id uuid primary key default gen_random_uuid(), department_key text not null references public.mc_admin_departments(department_key),
  period_start date not null, period_end date not null, submitted_by uuid not null references auth.users(id),
  submitted_to uuid references auth.users(id),
  report_status text not null default 'draft' check(report_status in ('draft','submitted','reviewed','forwarded')),
  auto_metrics jsonb not null default '{}'::jsonb, manager_notes text not null default '',
  submitted_at timestamptz, reviewed_at timestamptz, forwarded_at timestamptz,
  director_summary jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(department_key,period_start,period_end,submitted_by)
);
create table if not exists public.mc_task_activity_log (
  id bigint generated always as identity primary key, task_id uuid not null references public.mc_director_tasks(id) on delete restrict,
  actor_user_id uuid references auth.users(id), event_type text not null, old_status text, new_status text,
  staff_response text, occurred_at timestamptz not null default now()
);
create index if not exists mc_task_activity_task_idx on public.mc_task_activity_log(task_id,occurred_at);
create or replace function public.mc_log_director_task_activity()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  insert into public.mc_task_activity_log(task_id,actor_user_id,event_type,new_status,staff_response)
  values(new.id,new.assigned_by,'assigned',new.status,null);
  return new;
 end if;
 if old.status is distinct from new.status or old.staff_response is distinct from new.staff_response then
  insert into public.mc_task_activity_log(task_id,actor_user_id,event_type,old_status,new_status,staff_response)
  values(new.id,coalesce(auth.uid(),new.assigned_by),'status_update',old.status,new.status,new.staff_response);
 end if;
 return new;
end $$;
revoke all on function public.mc_log_director_task_activity() from public,anon,authenticated;
drop trigger if exists mc_director_task_activity_trigger on public.mc_director_tasks;
create trigger mc_director_task_activity_trigger after insert or update on public.mc_director_tasks
for each row execute function public.mc_log_director_task_activity();
create table if not exists public.mc_employee_promotion_reviews (
 id uuid primary key default gen_random_uuid(), employee_user_id uuid not null references public.mc_employee_profiles(user_id) on delete restrict,
 from_level text not null references public.mc_employee_levels(level_code), proposed_level text not null references public.mc_employee_levels(level_code),
 service_months integer not null default 0, completed_tasks integer not null default 0, qualification_summary text,
 gemini_summary jsonb, decision text not null default 'pending' check(decision in ('pending','approved','declined')),
 decided_by uuid references auth.users(id), decided_at timestamptz, created_at timestamptz not null default now()
);
alter table public.mc_employee_profiles enable row level security;
alter table public.mc_employee_levels enable row level security;
alter table public.mc_payroll_schedules enable row level security;
alter table public.mc_payroll_runs enable row level security;
alter table public.mc_payroll_items enable row level security;
alter table public.mc_department_monthly_reports enable row level security;
alter table public.mc_task_activity_log enable row level security;
alter table public.mc_employee_promotion_reviews enable row level security;
revoke all on public.mc_employee_profiles,public.mc_employee_levels,public.mc_payroll_schedules,public.mc_payroll_runs,
 public.mc_payroll_items,public.mc_department_monthly_reports,public.mc_task_activity_log,public.mc_employee_promotion_reviews from public,anon,authenticated;
grant all on public.mc_employee_profiles,public.mc_employee_levels,public.mc_payroll_schedules,public.mc_payroll_runs,
 public.mc_payroll_items,public.mc_department_monthly_reports,public.mc_task_activity_log,public.mc_employee_promotion_reviews to service_role;
