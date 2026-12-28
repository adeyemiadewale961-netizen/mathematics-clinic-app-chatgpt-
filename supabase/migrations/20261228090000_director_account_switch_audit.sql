create table if not exists public.mc_director_account_switch_audit (
  id bigint generated always as identity primary key,
  director_user_id uuid not null references auth.users(id) on delete restrict,
  target_user_id uuid not null references auth.users(id) on delete restrict,
  target_clinic_id text not null,
  target_role text not null,
  action text not null check (action in ('switch_token_issued')),
  created_at timestamptz not null default now()
);
create index if not exists mc_director_account_switch_audit_actor_time_idx
  on public.mc_director_account_switch_audit(director_user_id, created_at desc);
create index if not exists mc_director_account_switch_audit_target_time_idx
  on public.mc_director_account_switch_audit(target_clinic_id, created_at desc);
alter table public.mc_director_account_switch_audit enable row level security;
revoke all on public.mc_director_account_switch_audit from anon, authenticated;