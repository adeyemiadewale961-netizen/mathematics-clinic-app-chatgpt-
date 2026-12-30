create table if not exists public.mc_saved_contacts (
 id uuid primary key default gen_random_uuid(),
 owner_user_id uuid not null references auth.users(id) on delete cascade,
 contact_user_id uuid null references auth.users(id) on delete set null,
 clinic_id text null,
 display_name text not null,
 phone text not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(length(trim(display_name)) between 1 and 160),
 check(length(trim(phone)) between 3 and 40)
);
create unique index if not exists mc_saved_contacts_owner_user_unique on public.mc_saved_contacts(owner_user_id,contact_user_id) where contact_user_id is not null;
create unique index if not exists mc_saved_contacts_owner_phone_unique on public.mc_saved_contacts(owner_user_id,phone) where contact_user_id is null;
create index if not exists mc_saved_contacts_owner_name_idx on public.mc_saved_contacts(owner_user_id,lower(display_name));
alter table public.mc_saved_contacts enable row level security;
drop policy if exists mc_saved_contacts_owner_all on public.mc_saved_contacts;
create policy mc_saved_contacts_owner_all on public.mc_saved_contacts for all to authenticated using(owner_user_id=(select auth.uid())) with check(owner_user_id=(select auth.uid()));
grant select,insert,update,delete on public.mc_saved_contacts to authenticated;
