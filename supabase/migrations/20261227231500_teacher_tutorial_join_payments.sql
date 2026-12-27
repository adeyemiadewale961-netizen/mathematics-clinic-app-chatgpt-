create table if not exists public.mc_teacher_tutorial_student_payments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.mc_teacher_tutorial_sessions(id) on delete cascade,
  student_user_id uuid not null references auth.users(id) on delete restrict,
  payer_user_id uuid not null references auth.users(id) on delete restrict,
  payer_role text not null check (payer_role in ('parent','teacher')),
  amount_minor bigint not null check (amount_minor >= 0),
  currency_code text not null references public.mc_currency_catalog(currency_code),
  payment_provider text not null default 'paystack',
  payment_reference text not null unique,
  payment_status text not null default 'pending' check (payment_status in ('pending','paid','failed')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(session_id,student_user_id)
);
create index if not exists mc_tutorial_student_payments_payer_idx
  on public.mc_teacher_tutorial_student_payments(payer_user_id,created_at desc);
alter table public.mc_teacher_tutorial_student_payments enable row level security;
revoke all on public.mc_teacher_tutorial_student_payments from public,anon,authenticated;
grant select,insert,update,delete on public.mc_teacher_tutorial_student_payments to service_role;
