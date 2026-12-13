drop policy if exists "Director manages lesson units" on public.mc_lesson_units;
create policy "Authorized lesson managers manage lesson units"
on public.mc_lesson_units
for all to authenticated
using (public.mc_can_manage_lesson_videos())
with check (public.mc_can_manage_lesson_videos());