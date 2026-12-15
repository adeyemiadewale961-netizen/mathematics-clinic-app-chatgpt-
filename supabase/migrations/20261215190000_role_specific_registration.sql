-- Registration now allows parents and teachers to have no academic level.
-- Birthday validation uses the full calendar date and current date.
alter table public.mc_clinic_accounts add column if not exists marital_status text;
alter table public.mc_clinic_accounts add column if not exists number_of_children smallint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='mc_clinic_accounts_marital_status_check') then
    alter table public.mc_clinic_accounts add constraint mc_clinic_accounts_marital_status_check check (marital_status is null or marital_status in ('Married','Divorced'));
  end if;
  if not exists (select 1 from pg_constraint where conname='mc_clinic_accounts_number_of_children_check') then
    alter table public.mc_clinic_accounts add constraint mc_clinic_accounts_number_of_children_check check (number_of_children is null or number_of_children between 0 and 30);
  end if;
end $$;
-- mc_register_phone_pin_account and mc_register_phone_pin_account_with_track
-- were replaced in Supabase to enforce nullable academic levels for parents/teachers
-- and mandatory levels only for students.