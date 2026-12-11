drop policy if exists "eligible teachers express assignment interest" on public.mc_assignment_teacher_interests;
create policy "eligible teachers express assignment interest" on public.mc_assignment_teacher_interests for insert to authenticated
with check(teacher_user_id=(select auth.uid())
 and (select public.mc_current_user_has_role(array['teacher']))
 and exists(select 1 from public.mc_assignment_teacher_permissions p
   where p.teacher_user_id=(select auth.uid()) and p.revoked_at is null
   and p.allowed_levels @> array[(select o.level from public.mc_assignment_orders o where o.id=order_id)]::smallint[])
 and exists(select 1 from public.mc_assignment_orders o where o.id=order_id and o.status in ('paid','queued')));
drop policy if exists "approved staff may review another teacher's solution" on public.mc_assignment_solution_reviews;
revoke insert on public.mc_assignment_solution_reviews from authenticated;
