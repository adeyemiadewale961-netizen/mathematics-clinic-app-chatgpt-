alter table public.mc_app_settings
  drop constraint if exists mc_app_settings_multiplication_settings_check;
alter table public.mc_app_settings
  add constraint mc_app_settings_multiplication_settings_check check (
    multiplication_competition_minute between 0 and 59
    and multiplication_progressive_per_hour between 0 and 6
    and multiplication_school_start_hour between 0 and 23
    and multiplication_school_end_hour between 1 and 24
    and multiplication_school_start_hour < multiplication_school_end_hour
    and multiplication_level1_seconds between 5 and 60
    and multiplication_level2_seconds between 5 and 60
    and multiplication_level3_seconds between 5 and 60
    and multiplication_level1_seconds > multiplication_level2_seconds
    and multiplication_level2_seconds > multiplication_level3_seconds
  );