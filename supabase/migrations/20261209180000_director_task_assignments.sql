-- Director-controlled task assignments for managers and authorised staff.
create table if not exists public.mc_director_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 3 and 180),
  description text not null check (length(btrim(description)) between 3 and 8000),
  assigned_to uuid not null references auth.users(id) on delete restrict,
  assigned_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'assigned'
    check (status in ('assigned','in_progress','blocked','completed','cancelled')),
  due_at timestamptz,
  staff_response text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists mc_director_tasks_assignee_idx
  on public.mc_director_tasks(assigned_to,status,created_at desc);
create index if not exists mc_director_tasks_assigner_idx
  on public.mc_director_tasks(assigned_by,created_at desc);
alter table public.mc_director_tasks enable row level security;
revoke all on public.mc_director_tasks from public,anon,authenticated;
grant all on public.mc_director_tasks to service_role;
comment on table public.mc_director_tasks is
  'Private Director-assigned staff tasks. Reads and writes are performed through the authenticated director-control Edge Function.';
