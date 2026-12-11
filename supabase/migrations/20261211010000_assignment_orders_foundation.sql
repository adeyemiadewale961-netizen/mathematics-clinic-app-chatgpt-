create table if not exists public.mc_assignment_service_prices (
  service_type text primary key check (service_type in ('picture','recorded_video','live')),
  amount_kobo integer not null check (amount_kobo >= 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
insert into public.mc_assignment_service_prices(service_type,amount_kobo,enabled)
values ('picture',50000,true),('recorded_video',150000,true),('live',0,false)
on conflict (service_type) do nothing;

create table if not exists public.mc_assignment_orders (
  id uuid primary key default gen_random_uuid(),
  customer_user_id uuid not null references auth.users(id) on delete restrict,
  learner_user_id uuid references auth.users(id) on delete restrict,
  service_type text not null check(service_type in ('picture','recorded_video','live')),
  question_text text not null check(length(btrim(question_text)) between 10 and 6000),
  level smallint not null check(level between 1 and 3),
  subject text not null default 'Mathematics' check(subject = 'Mathematics'),
  amount_kobo integer not null check(amount_kobo > 0),
  currency text not null default 'NGN' check(currency = 'NGN'),
  status text not null default 'awaiting_payment' check(status in ('awaiting_payment','payment_pending','paid','queued','assigned','in_progress','review','completed','cancelled','refunded','payment_failed')),
  payment_provider text not null default 'paystack' check(payment_provider in ('paystack','google_play','manual')),
  payment_reference text unique,
  gateway_transaction_id text,
  paid_at timestamptz,
  preferred_slots jsonb not null default '[]'::jsonb check(jsonb_typeof(preferred_slots)='array' and jsonb_array_length(preferred_slots)<=6),
  assigned_teacher_user_id uuid references auth.users(id),
  teacher_alias text not null default 'MCS',
  private_drive_file_id text,
  youtube_video_id text,
  public_release_status text not null default 'not_ready' check(public_release_status in ('not_ready','pending_review','approved','published','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(service_type <> 'live' or jsonb_array_length(preferred_slots) >= 2)
);
create index if not exists mc_assignment_orders_customer_idx on public.mc_assignment_orders(customer_user_id,created_at desc);
create index if not exists mc_assignment_orders_status_idx on public.mc_assignment_orders(status,created_at);
alter table public.mc_assignment_orders enable row level security;
alter table public.mc_assignment_service_prices enable row level security;

drop policy if exists "customers read own assignment orders" on public.mc_assignment_orders;
create policy "customers read own assignment orders" on public.mc_assignment_orders
for select to authenticated using(customer_user_id=auth.uid() or learner_user_id=auth.uid()
 or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
drop policy if exists "director reads assignment prices" on public.mc_assignment_service_prices;
create policy "authenticated users read enabled assignment prices" on public.mc_assignment_service_prices
for select to authenticated using(enabled=true or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
revoke all on public.mc_assignment_orders from anon, authenticated;
grant select on public.mc_assignment_orders to authenticated;
revoke all on public.mc_assignment_service_prices from anon, authenticated;
grant select on public.mc_assignment_service_prices to authenticated;
