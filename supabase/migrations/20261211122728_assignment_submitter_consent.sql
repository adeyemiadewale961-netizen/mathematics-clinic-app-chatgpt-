alter table public.mc_assignment_orders
  add column if not exists submitter_attested_at timestamptz,
  add column if not exists minor_consent_confirmed boolean not null default false,
  add column if not exists terms_version text not null default 'assignment-v1';
alter table public.mc_assignment_orders
  drop constraint if exists mc_assignment_orders_terms_version_check;
alter table public.mc_assignment_orders
  add constraint mc_assignment_orders_terms_version_check
  check(length(terms_version) between 1 and 32);
