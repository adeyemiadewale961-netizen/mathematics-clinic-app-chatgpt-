create index if not exists mc_assignment_teacher_permissions_granted_by_idx on public.mc_assignment_teacher_permissions(granted_by);
create index if not exists mc_assignment_teacher_permissions_revoked_by_idx on public.mc_assignment_teacher_permissions(revoked_by) where revoked_by is not null;
create index if not exists mc_assignment_reviews_reviewer_idx on public.mc_assignment_solution_reviews(reviewer_user_id,created_at desc);
create index if not exists mc_assignment_refunds_requested_by_idx on public.mc_assignment_refund_events(requested_by);
drop policy if exists "eligible teachers express assignment interest" on public.mc_assignment_teacher_interests;
create policy "eligible teachers express assignment interest" on public.mc_assignment_teacher_interests for insert to authenticated
with check(teacher_user_id=(select auth.uid())
 and (select public.mc_current_user_has_role(array['teacher']))
 and exists(select 1 from public.mc_assignment_teacher_permissions p join public.mc_assignment_orders o on o.level=any(p.allowed_levels)
   where p.teacher_user_id=(select auth.uid()) and p.revoked_at is null and o.id=order_id)
 and exists(select 1 from public.mc_assignment_orders o where o.id=order_id and o.status in ('paid','queued') and o.customer_user_id<>(select auth.uid())));
drop policy if exists "approved staff may review another teacher's solution" on public.mc_assignment_solution_reviews;
create policy "approved staff may review another teacher's solution" on public.mc_assignment_solution_reviews for insert to authenticated
with check(reviewer_user_id=(select auth.uid())
 and ((select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))
   or ((select public.mc_current_user_has_role(array['teacher'])) and exists(select 1 from public.mc_assignment_teacher_permissions p where p.teacher_user_id=(select auth.uid()) and p.revoked_at is null)))
 and exists(select 1 from public.mc_assignment_orders o where o.id=order_id and o.assigned_teacher_user_id<>(select auth.uid())));
