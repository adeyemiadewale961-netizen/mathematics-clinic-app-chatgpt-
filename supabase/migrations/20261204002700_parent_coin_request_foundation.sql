-- Parent coin requests: server-only foundation required by the postponement workflow.
create table if not exists public.mc_parent_coin_requests (
  id uuid primary key default gen_random_uuid(),
  child_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  parent_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  requested_coins integer not null check (requested_coins between 1 and 1000000),
  note text check (note is null or length(note) <= 500),
  status text not null default 'pending'
    check (status in ('pending','postponed','acknowledged','accepted','fulfilled','declined','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mc_parent_coin_requests_not_self check (child_clinic_id <> parent_clinic_id)
);
create index if not exists mc_parent_coin_requests_parent_created_idx
  on public.mc_parent_coin_requests(parent_clinic_id, created_at desc);
create index if not exists mc_parent_coin_requests_child_created_idx
  on public.mc_parent_coin_requests(child_clinic_id, created_at desc);
alter table public.mc_parent_coin_requests enable row level security;
revoke all on public.mc_parent_coin_requests from public, anon, authenticated;
grant all on public.mc_parent_coin_requests to service_role;
drop trigger if exists mc_parent_coin_requests_set_updated_at on public.mc_parent_coin_requests;
create trigger mc_parent_coin_requests_set_updated_at
  before update on public.mc_parent_coin_requests
  for each row execute function public.set_updated_at();
