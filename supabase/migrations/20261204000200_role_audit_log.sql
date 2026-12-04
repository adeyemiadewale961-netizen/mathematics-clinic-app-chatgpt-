-- Audit trail for privileged role changes.
create table if not exists public.role_audit_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid not null references auth.users(id),
  target_user_id uuid not null references auth.users(id),
  action text not null check (action in ('role_assigned', 'role_revoked')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists role_audit_log_actor_idx on public.role_audit_log(actor_user_id);
create index if not exists role_audit_log_target_idx on public.role_audit_log(target_user_id);
create index if not exists role_audit_log_created_at_idx on public.role_audit_log(created_at desc);

alter table public.role_audit_log enable row level security;
revoke all on public.role_audit_log from anon, authenticated;
-- Only trusted Edge Functions using the service role may write/read this audit table.
