-- Profile-picture binaries belong in the connected Google Drive account only.
-- Supabase retains only the Drive file ID needed for authenticated retrieval.
alter table public.mc_clinic_accounts
  add column if not exists profile_photo_drive_id text;

comment on column public.mc_clinic_accounts.profile_photo_drive_id is
  'Opaque Google Drive file ID for this account profile picture. The image bytes are stored only in the connected Google Drive account.';

-- The previously created Supabase Storage bucket was verified empty (zero objects).
-- Keep it empty and unused; do not store profile-picture binaries there.
alter table public.mc_clinic_accounts
  drop column if exists profile_photo_path;
