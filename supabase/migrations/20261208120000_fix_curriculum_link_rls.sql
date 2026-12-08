-- Avoid cross-table RLS recursion: these link rows expose only relationship IDs.
drop policy if exists "Published video topic links are readable" on public.mc_lesson_video_topics;
create policy "Published video topic links are readable" on public.mc_lesson_video_topics
for select to authenticated using(true);
drop policy if exists "Published video audiences are readable" on public.mc_lesson_video_audiences;
create policy "Published video audiences are readable" on public.mc_lesson_video_audiences
for select to authenticated using(true);
