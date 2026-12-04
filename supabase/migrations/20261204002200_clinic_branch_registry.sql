-- Mathematics Clinic: canonical branch registry and branch-scope integrity.
-- REVIEW ONLY. Do not apply to staging or production without separate owner approval.
-- Before applying, confirm no existing branch registry or conflicting branch_id usage.

create table if not exists public.mc_branches (
  id uuid primary key default gen_random_uuid(),
  branch_code text not null unique
    check (branch_code = upper(btrim(branch_code))
      and branch_code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
  branch_name text not null
    check (length(btrim(branch_name)) between 2 and 120),
  status text not null default 'active'
    check (status in ('active', 'archived')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mc_branches_status_idx
  on public.mc_branches(status);

create table if not exists public.mc_branch_audit_log (
  id bigint generated always as identity primary key,
  branch_id uuid not null references public.mc_branches(id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('branch_created', 'branch_archived')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists mc_branch_audit_branch_idx
  on public.mc_branch_audit_log(branch_id, created_at desc);

-- Every non-global role grant must point to a real registered branch.
-- Existing non-null branch IDs must be reconciled before this constraint is added.
alter table public.user_roles
  add constraint user_roles_branch_id_mc_branches_fkey
  foreign key (branch_id) references public.mc_branches(id)
  on update restrict on delete restrict;

alter table public.mc_branches enable row level security;
alter table public.mc_branch_audit_log enable row level security;

drop policy if exists mc_branches_read_authorized on public.mc_branches;
create policy mc_branches_read_authorized
on public.mc_branches for select
to authenticated
using (
  exists (
    select 1
    from public.user_roles ur
    where ur.user_id = (select auth.uid())
      and ur.role = 'director'
      and ur.branch_id is null
  )
  or exists (
    select 1
    from public.user_roles ur
    where ur.user_id = (select auth.uid())
      and ur.branch_id = mc_branches.id
  )
);

-- Branch writes and audit reads are service-role only. There is deliberately
-- no authenticated insert/update/delete policy and no client-side authority.
revoke all on public.mc_branches from anon, authenticated;
grant select on public.mc_branches to authenticated;
revoke all on public.mc_branch_audit_log from anon, authenticated;

drop trigger if exists mc_branches_set_updated_at on public.mc_branches;
create trigger mc_branches_set_updated_at
before update on public.mc_branches
for each row execute function public.set_updated_at();

-- Only a trusted Edge Function may call this function after deriving the actor
-- UUID from a verified Supabase Auth JWT. The database independently checks
-- that the actor holds a global Director grant.
create or replace function public.mc_create_branch_with_audit(
  p_actor_user_id uuid,
  p_branch_code text,
  p_branch_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_name text;
  v_branch public.mc_branches;
begin
  v_code := upper(btrim(coalesce(p_branch_code, '')));
  v_name := btrim(coalesce(p_branch_name, ''));

  if p_actor_user_id is null
     or v_code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'
     or length(v_name) not between 2 and 120 then
    raise exception 'A valid Director, branch code, and branch name are required'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_actor_user_id
      and ur.role = 'director'
      and ur.branch_id is null
  ) then
    raise exception 'Only the global Director can create a branch'
      using errcode = '42501';
  end if;

  insert into public.mc_branches (branch_code, branch_name, created_by)
  values (v_code, v_name, p_actor_user_id)
  returning * into v_branch;

  insert into public.mc_branch_audit_log
    (branch_id, actor_user_id, action, details)
  values (
    v_branch.id,
    p_actor_user_id,
    'branch_created',
    jsonb_build_object('branch_code', v_code, 'branch_name', v_name)
  );

  return jsonb_build_object(
    'id', v_branch.id,
    'branch_code', v_branch.branch_code,
    'branch_name', v_branch.branch_name,
    'status', v_branch.status,
    'created_at', v_branch.created_at
  );
end;
$$;

revoke all on function public.mc_create_branch_with_audit(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.mc_create_branch_with_audit(uuid, text, text)
  to service_role;

comment on table public.mc_branches is
  'Canonical Mathematics Clinic branch registry. Branch membership is expressed only through user_roles.branch_id.';
comment on constraint user_roles_branch_id_mc_branches_fkey on public.user_roles is
  'Prevents branch-scoped role grants from referring to a nonexistent branch.';
