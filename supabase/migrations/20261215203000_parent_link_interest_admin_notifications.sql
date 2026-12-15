-- Parent child-link interest capture and admin alerts.
alter table public.mc_clinic_accounts
  add column if not exists requested_child_clinic_id text;

create table if not exists public.mc_parent_link_interest_requests (
  id uuid primary key default gen_random_uuid(),
  parent_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete cascade,
  requested_child_clinic_id text,
  status text not null default 'pending' check (status in ('pending','contacted','completed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists mc_parent_link_interest_pending_idx
  on public.mc_parent_link_interest_requests(status, created_at desc);

alter table public.mc_parent_link_interest_requests enable row level security;
revoke all on public.mc_parent_link_interest_requests from anon, authenticated;

create or replace function public.mc_notify_parent_link_interest()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_child_id text;
  v_request_id uuid;
  v_admin_count integer := 0;
begin
  if new.account_role <> 'parent'
     or coalesce(new.wants_to_link_children, false) is not true
     or nullif(trim(coalesce(new.requested_child_clinic_id, '')), '') is null then
    return new;
  end if;

  v_child_id := upper(regexp_replace(new.requested_child_clinic_id, '[[:space:]]+', '', 'g'));
  if v_child_id !~ '^MCS[0-9]{2,8}$' then
    return new;
  end if;

  insert into public.mc_parent_link_interest_requests(parent_clinic_id, requested_child_clinic_id)
  values (new.clinic_id, v_child_id)
  returning id into v_request_id;

  insert into public.mc_notifications(user_id, category, title, body, payload, scheduled_for, idempotency_key)
  select distinct ur.user_id,
    'family_link',
    'Parent requested child-link assistance',
    new.full_name || ' (' || new.clinic_id || ') wants to link student ' || v_child_id || '. Please contact the parent and guide the verified linking process.',
    jsonb_build_object('type','parent_link_interest','request_id',v_request_id,'parent_clinic_id',new.clinic_id,'student_clinic_id',v_child_id),
    now(),
    'parent-link-interest:' || v_request_id::text || ':' || ur.user_id::text
  from public.user_roles ur
  where ur.role in ('director','lead','admin')
    and (ur.branch_id is null or ur.role in ('lead','admin'))
  on conflict (idempotency_key) do nothing;

  get diagnostics v_admin_count = row_count;
  return new;
end;
$$;

drop trigger if exists mc_parent_link_interest_notify on public.mc_clinic_accounts;
create trigger mc_parent_link_interest_notify
after update of wants_to_link_children, requested_child_clinic_id
on public.mc_clinic_accounts
for each row
when (new.account_role = 'parent')
execute function public.mc_notify_parent_link_interest();
