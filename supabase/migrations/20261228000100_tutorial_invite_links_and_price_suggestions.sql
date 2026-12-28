-- Private student-specific tutorial invitation links and Director-reviewed international price drafts.
alter table public.mc_teacher_tutorial_session_invites
  add column if not exists invite_token_hash text,
  add column if not exists invite_token_expires_at timestamptz,
  add column if not exists invite_token_revoked_at timestamptz;

create unique index if not exists mc_teacher_tutorial_invite_token_hash_uidx
  on public.mc_teacher_tutorial_session_invites (invite_token_hash)
  where invite_token_hash is not null;

create table if not exists public.mc_service_price_suggestions (
  id uuid primary key default gen_random_uuid(),
  service_key text not null references public.mc_pricing_services(service_key),
  currency_code text not null references public.mc_currency_catalog(currency_code),
  country_code text,
  suggested_amount_minor bigint not null check (suggested_amount_minor >= 0),
  base_amount_minor bigint not null,
  base_currency_code text not null default 'NGN',
  rate_per_ngn numeric(24,12) not null,
  rate_source text not null,
  rate_as_of date not null,
  rounding_method text not null,
  status text not null default 'pending' check (status in ('pending','applied','dismissed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid
);

alter table public.mc_service_price_suggestions enable row level security;
