alter table public.mc_app_settings
  drop constraint if exists mc_app_settings_multiplication_music_volume_bounds;
update public.mc_app_settings
set multiplication_music_volume_min = 0,
    multiplication_music_volume_max = 10,
    multiplication_music_volume_default = 5
where id = true;
alter table public.mc_app_settings
  add constraint mc_app_settings_multiplication_music_volume_bounds
  check (
    multiplication_music_volume_min between 0 and 10
    and multiplication_music_volume_max between 0 and 10
    and multiplication_music_volume_min <= multiplication_music_volume_max
    and multiplication_music_volume_default between multiplication_music_volume_min and multiplication_music_volume_max
  );
