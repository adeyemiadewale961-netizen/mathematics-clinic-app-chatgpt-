alter table public.mc_lesson_units
  add column if not exists audio_position text not null default 'after';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.mc_lesson_units'::regclass
      and conname = 'mc_lesson_units_audio_position_check'
  ) then
    alter table public.mc_lesson_units
      add constraint mc_lesson_units_audio_position_check
      check (audio_position in ('before', 'after'));
  end if;
end
$$;
