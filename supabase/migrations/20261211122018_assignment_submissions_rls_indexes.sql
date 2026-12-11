create index if not exists mc_assignment_submissions_reviewed_by_idx on public.mc_assignment_submissions(reviewed_by) where reviewed_by is not null;
create index if not exists mc_assignment_submissions_student_user_id_idx on public.mc_assignment_submissions(student_user_id);
drop policy if exists "assigned teachers and staff review submissions" on public.mc_assignment_submissions;
create policy "assigned teachers and staff review submissions" on public.mc_assignment_submissions for update to authenticated
using (
 exists(select 1 from public.mc_assignments a where a.id=mc_assignment_submissions.assignment_id and a.teacher_user_id=(select auth.uid()))
 or (select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))
)
with check (
 exists(select 1 from public.mc_assignments a where a.id=mc_assignment_submissions.assignment_id and a.teacher_user_id=(select auth.uid()))
 or (select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))
);
drop policy if exists "students see own submissions and teachers see assignment submis" on public.mc_assignment_submissions;
create policy "students see own submissions and teachers see assignment submis" on public.mc_assignment_submissions for select to authenticated
using (
 student_user_id=(select auth.uid())
 or exists(select 1 from public.mc_assignments a where a.id=mc_assignment_submissions.assignment_id and a.teacher_user_id=(select auth.uid()))
 or (select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))
);
drop policy if exists "students submit own work" on public.mc_assignment_submissions;
create policy "students submit own work" on public.mc_assignment_submissions for insert to authenticated
with check (
 student_user_id=(select auth.uid())
 and (select public.mc_current_user_has_role(array['student']))
 and exists(select 1 from public.mc_assignments a where a.id=mc_assignment_submissions.assignment_id and a.status='published')
);
