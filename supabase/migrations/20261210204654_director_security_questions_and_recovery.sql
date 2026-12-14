-- Director recovery answers are stored only as bcrypt hashes. Plain-text answers never enter the database.
create table if not exists public.mc_director_security_answers (
  clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete cascade,
  question_key text not null check (question_key in (
    'first_school',
    'childhood_nickname',
    'first_teacher',
    'first_street',
    'first_pet',
    'first_book',
    'first_job'
  )),
  answer_hash text not null check (answer_hash like '$2%'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (clinic_id, question_key)
);

create table if not exists public.mc_director_security_audit (
  id uuid primary key default gen_random_uuid(),
  clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action in (
    'security_questions_saved',
    'pin_reset_with_security_questions',
    'password_reset_email_sent'
  )),
  created_at timestamptz not null default now()
);

create index if not exists mc_director_security_audit_created_at_idx
  on public.mc_director_security_audit (clinic_id, created_at desc);

alter table public.mc_director_security_answers enable row level security;
alter table public.mc_director_security_audit enable row level security;

revoke all on public.mc_director_security_answers from public, anon, authenticated;
revoke all on public.mc_director_security_audit from public, anon, authenticated;
grant all on public.mc_director_security_answers to service_role;
grant all on public.mc_director_security_audit to service_role;

comment on table public.mc_director_security_answers is
  'Director-only recovery question keys and bcrypt answer hashes. Accessible only to trusted service-role Edge Functions.';
comment on table public.mc_director_security_audit is
  'Append-only audit trail for Director recovery question and recovery actions.';
