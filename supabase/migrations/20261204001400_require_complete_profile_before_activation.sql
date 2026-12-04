-- Mathematics Clinic: require complete registration demographics before account activation.
-- SOURCE ONLY. Do not apply without separate owner approval.
-- Migration 012 creates mc_clinic_accounts; this migration must follow it.
-- Explicit IS NOT NULL checks are required because PostgreSQL CHECK constraints
-- accept NULL/unknown results.

alter table public.mc_clinic_accounts
  add constraint mc_clinic_accounts_active_profile_complete
  check (
    account_status <> 'active'
    or (
      gender is not null
      and gender in ('Male', 'Female')
      and (
        (
          account_role in ('parent', 'teacher')
          and salutation is not null
          and salutation in ('Mr', 'Miss', 'Mrs')
        )
        or (account_role = 'student' and salutation is null)
        or account_role = 'lead'
      )
    )
  );

comment on constraint mc_clinic_accounts_active_profile_complete on public.mc_clinic_accounts is
  'An account cannot be activated until gender is selected; parents and teachers also require Mr/Miss/Mrs, while students have no title.';
