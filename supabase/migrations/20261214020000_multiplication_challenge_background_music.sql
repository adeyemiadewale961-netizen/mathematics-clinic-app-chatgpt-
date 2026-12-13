alter table public.mc_app_settings
  add column if not exists multiplication_music_enabled boolean not null default true,
  add column if not exists multiplication_music_track_a_url text,
  add column if not exists multiplication_music_track_b_url text,
  add column if not exists multiplication_music_volume_min smallint not null default 30,
  add column if not exists multiplication_music_volume_max smallint not null default 40,
  add column if not exists multiplication_music_volume_default smallint not null default 35;

alter table public.mc_app_settings
  drop constraint if exists mc_app_settings_multiplication_music_volume_bounds,
  add constraint mc_app_settings_multiplication_music_volume_bounds
    check (
      multiplication_music_volume_min between 0 and 100
      and multiplication_music_volume_max between 0 and 100
      and multiplication_music_volume_min <= multiplication_music_volume_max
      and multiplication_music_volume_default between multiplication_music_volume_min and multiplication_music_volume_max
    );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mc-multiplication-music', 'mc-multiplication-music', true, 20971520,
        array['audio/mpeg','audio/mp4','audio/aac','video/mp4','audio/x-m4a'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Multiplication music public read" on storage.objects;
create policy "Multiplication music public read"
on storage.objects for select
to public
using (bucket_id = 'mc-multiplication-music');

drop policy if exists "Director manages multiplication music uploads" on storage.objects;
create policy "Director manages multiplication music uploads"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'mc-multiplication-music'
  and public.mc_current_user_has_role(array['director']::text[])
);

drop policy if exists "Director manages multiplication music updates" on storage.objects;
create policy "Director manages multiplication music updates"
on storage.objects for update
to authenticated
using (
  bucket_id = 'mc-multiplication-music'
  and public.mc_current_user_has_role(array['director']::text[])
)
with check (
  bucket_id = 'mc-multiplication-music'
  and public.mc_current_user_has_role(array['director']::text[])
);

drop policy if exists "Director manages multiplication music deletes" on storage.objects;
create policy "Director manages multiplication music deletes"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'mc-multiplication-music'
  and public.mc_current_user_has_role(array['director']::text[])
);
