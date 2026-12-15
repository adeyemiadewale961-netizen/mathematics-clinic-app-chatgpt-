alter table public.mc_clinic_accounts
  add column if not exists parent_qualification text,
  add column if not exists occupation text,
  add column if not exists is_single_parent boolean,
  add column if not exists wants_to_link_children boolean;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mc_clinic_accounts_parent_qualification_check') then
    alter table public.mc_clinic_accounts add constraint mc_clinic_accounts_parent_qualification_check
      check (parent_qualification is null or parent_qualification in (
        'Primary school graduate',
        'Secondary school graduate',
        'First degree (Bachelor''s degree)',
        'Second degree (Master''s degree)',
        'Third degree (Doctorate/PhD)'
      ));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'mc_clinic_accounts_occupation_length_check') then
    alter table public.mc_clinic_accounts add constraint mc_clinic_accounts_occupation_length_check
      check (occupation is null or length(occupation) <= 120);
  end if;
end $$;