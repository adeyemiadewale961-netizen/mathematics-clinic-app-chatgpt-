create table if not exists public.mc_assignment_order_audit (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.mc_assignment_orders(id) on delete restrict,
 actor_user_id uuid references auth.users(id) on delete set null,
 action text not null check(action in ('created','payment_started','paid','teacher_granted','teacher_revoked','teacher_interest','teacher_assigned','teacher_reassigned','review_submitted','refund_requested','refund_processed','completed','cancelled')),
 metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
 created_at timestamptz not null default now()
);
create index if not exists mc_assignment_order_audit_order_idx on public.mc_assignment_order_audit(order_id,created_at desc);
create index if not exists mc_assignment_order_audit_actor_idx on public.mc_assignment_order_audit(actor_user_id,created_at desc);
alter table public.mc_assignment_order_audit enable row level security;
create policy "assignment audit is staff only" on public.mc_assignment_order_audit for select to authenticated
using((select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])));
revoke all on public.mc_assignment_order_audit from anon,authenticated;
grant select on public.mc_assignment_order_audit to authenticated;
