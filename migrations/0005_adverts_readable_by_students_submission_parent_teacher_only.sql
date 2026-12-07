-- Approved adverts are visible to the audience selected by the parent/teacher.
-- Students may read approved adverts for the home carousel, but cannot submit them.
drop policy if exists "adverts visible to parents teachers and staff" on public.mc_adverts;
drop policy if exists "approved adverts visible to intended audience" on public.mc_adverts;
create policy "approved adverts visible to intended audience"
on public.mc_adverts
for select
to authenticated
using (
  public.mc_current_user_has_role(array['director','lead','admin','manager','lead_admin'])
  or (
    status in ('approved','scheduled','published')
    and (
      (audience in ('all','students','ts','sp') and public.mc_current_user_has_role(array['student']))
      or (audience in ('all','teachers','tp','ts') and public.mc_current_user_has_role(array['teacher']))
      or (audience in ('all','parents','tp','sp') and public.mc_current_user_has_role(array['parent']))
    )
  )
);
-- Submission remains parent/teacher only. Students are intentionally excluded.
drop policy if exists "parents and teachers request adverts" on public.mc_adverts;
create policy "parents and teachers request adverts"
on public.mc_adverts
for insert
to authenticated
with check (
  owner_user_id = (select auth.uid())
  and public.mc_current_user_has_role(array['parent','teacher'])
);
