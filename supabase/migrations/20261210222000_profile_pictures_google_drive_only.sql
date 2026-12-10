-- Profile-picture binaries belong in the connected Google Drive account only.
-- Supabase retains only the Drive file ID needed for authenticated retrieval.
alter table public.mc_clinic_accounts
  add column if not exists profile_photo_drive_id text;

comment on column public.mc_clinic_accounts.profile_photo_drive_id is
  'Opaque Google Drive file ID for this account profile picture. The image bytes are stored only in the connected Google Drive account.';

do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'clinic-profile-photos') then
    raise exception 'The profile-photo Supabase Storage bucket is not empty; refusing to remove any files.';
  end if;
  delete from storage.buckets where id = 'clinic-profile-photos';
end $$;

alter table public.mc_clinic_accounts
  drop column if exists profile_photo_path;
