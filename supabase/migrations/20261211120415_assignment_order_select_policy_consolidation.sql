drop policy if exists "customers read own assignment orders" on public.mc_assignment_orders;
drop policy if exists "eligible teachers read anonymised assignment pool" on public.mc_assignment_orders;
create policy "authorised users read permitted assignment order fields" on public.mc_assignment_orders for select to authenticated
using(
 customer_user_id=(select auth.uid())
 or learner_user_id=(select auth.uid())
 or (select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))
 or (status in ('paid','queued') and customer_user_id<>(select auth.uid())
   and (select public.mc_current_user_has_role(array['teacher']))
   and exists(select 1 from public.mc_assignment_teacher_permissions p
     where p.teacher_user_id=(select auth.uid()) and p.revoked_at is null and level=any(p.allowed_levels)))
);
