alter table public.mc_saved_contacts alter column phone drop not null;
alter table public.mc_saved_contacts drop constraint if exists mc_saved_contacts_phone_check;
alter table public.mc_saved_contacts add constraint mc_saved_contacts_phone_check check(phone is null or length(trim(phone)) between 3 and 40);
drop index if exists public.mc_saved_contacts_owner_phone_unique;
create unique index mc_saved_contacts_owner_phone_unique on public.mc_saved_contacts(owner_user_id,phone) where contact_user_id is null and phone is not null;