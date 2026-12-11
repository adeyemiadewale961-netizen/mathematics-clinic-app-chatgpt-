create table if not exists public.mc_assignment_teacher_permissions (
  teacher_user_id uuid primary key references auth.users(id) on delete restrict,
  granted_by uuid not null references auth.users(id) on delete restrict,
  granted_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id),
  revoked_at timestamptz,
  allowed_levels smallint[] not null default array[1,2,3]::smallint[],
  check(cardinality(allowed_levels) between 1 and 3 and allowed_levels <@ array[1,2,3]::smallint[]),
  check((revoked_at is null)=(revoked_by is null))
);
create table if not exists public.mc_assignment_teacher_interests (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.mc_assignment_orders(id) on delete restrict,
  teacher_user_id uuid not null references auth.users(id) on delete restrict,
  availability_note text not null default '' check(length(availability_note)<=1000),
  status text not null default 'interested' check(status in ('interested','withdrawn','selected','not_selected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(order_id,teacher_user_id)
);
create table if not exists public.mc_assignment_solution_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.mc_assignment_orders(id) on delete restrict,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  verdict text not null check(verdict in ('correct','needs_correction')),
  score smallint check(score between 1 and 5),
  comment text not null default '' check(length(comment)<=3000),
  created_at timestamptz not null default now(),
  unique(order_id,reviewer_user_id)
);
create table if not exists public.mc_assignment_refund_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.mc_assignment_orders(id) on delete restrict,
  provider text not null check(provider in ('paystack','google_play')),
  provider_reference text,
  idempotency_key text not null unique,
  amount_kobo integer not null check(amount_kobo>0),
  status text not null default 'requested' check(status in ('requested','processing','succeeded','failed')),
  reason text not null,
  provider_response_code text,
  requested_by uuid not null references auth.users(id),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  check((status='succeeded')=(processed_at is not null))
);
create table if not exists public.mc_assignment_teacher_earnings (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.mc_assignment_orders(id) on delete restrict,
  teacher_user_id uuid not null references auth.users(id) on delete restrict,
  gross_kobo integer not null check(gross_kobo>=0),
  gateway_fee_kobo integer not null default 0 check(gateway_fee_kobo>=0),
  refund_kobo integer not null default 0 check(refund_kobo>=0),
  clinic_share_kobo integer not null default 0 check(clinic_share_kobo>=0),
  teacher_net_kobo integer not null check(teacher_net_kobo>=0),
  payout_status text not null default 'unapproved' check(payout_status in ('unapproved','approved','queued','paid','held')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists mc_assignment_interests_teacher_idx on public.mc_assignment_teacher_interests(teacher_user_id,created_at desc);
create index if not exists mc_assignment_interests_order_idx on public.mc_assignment_teacher_interests(order_id,status);
create index if not exists mc_assignment_reviews_order_idx on public.mc_assignment_solution_reviews(order_id,created_at desc);
create index if not exists mc_assignment_refunds_order_idx on public.mc_assignment_refund_events(order_id,created_at desc);
create index if not exists mc_assignment_earnings_teacher_idx on public.mc_assignment_teacher_earnings(teacher_user_id,created_at desc);
alter table public.mc_assignment_teacher_permissions enable row level security;
alter table public.mc_assignment_teacher_interests enable row level security;
alter table public.mc_assignment_solution_reviews enable row level security;
alter table public.mc_assignment_refund_events enable row level security;
alter table public.mc_assignment_teacher_earnings enable row level security;
create policy "teachers and staff read assignment eligibility" on public.mc_assignment_teacher_permissions for select to authenticated
using(teacher_user_id=(select auth.uid()) or (select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])));
create policy "teachers read own interests and staff read all" on public.mc_assignment_teacher_interests for select to authenticated
using(teacher_user_id=(select auth.uid()) or (select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])));
create policy "eligible teachers express assignment interest" on public.mc_assignment_teacher_interests for insert to authenticated
with check(teacher_user_id=(select auth.uid())
 and (select public.mc_current_user_has_role(array['teacher']))
 and exists(select 1 from public.mc_assignment_teacher_permissions p where p.teacher_user_id=(select auth.uid()) and p.revoked_at is null)
 and exists(select 1 from public.mc_assignment_orders o where o.id=order_id and o.status in ('paid','queued') and o.customer_user_id<>(select auth.uid())));
create policy "reviewers read own reviews and staff read all" on public.mc_assignment_solution_reviews for select to authenticated
using(reviewer_user_id=(select auth.uid()) or (select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])));
create policy "approved staff may review another teacher's solution" on public.mc_assignment_solution_reviews for insert to authenticated
with check(reviewer_user_id=(select auth.uid())
 and (select public.mc_current_user_has_role(array['teacher','director','manager','admin','lead','lead_admin']))
 and exists(select 1 from public.mc_assignment_orders o where o.id=order_id and o.assigned_teacher_user_id<>(select auth.uid())));
create policy "staff read assignment refund events" on public.mc_assignment_refund_events for select to authenticated
using((select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])));
create policy "teachers read own assignment earnings and staff read all" on public.mc_assignment_teacher_earnings for select to authenticated
using(teacher_user_id=(select auth.uid()) or (select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])));
revoke all on public.mc_assignment_teacher_permissions,public.mc_assignment_teacher_interests,public.mc_assignment_solution_reviews,public.mc_assignment_refund_events,public.mc_assignment_teacher_earnings from anon,authenticated;
grant select on public.mc_assignment_teacher_permissions,public.mc_assignment_teacher_interests,public.mc_assignment_solution_reviews,public.mc_assignment_refund_events,public.mc_assignment_teacher_earnings to authenticated;
grant insert on public.mc_assignment_teacher_interests,public.mc_assignment_solution_reviews to authenticated;
