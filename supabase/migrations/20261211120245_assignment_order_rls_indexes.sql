create index if not exists mc_assignment_orders_learner_idx on public.mc_assignment_orders(learner_user_id) where learner_user_id is not null;
create index if not exists mc_assignment_orders_assigned_teacher_idx on public.mc_assignment_orders(assigned_teacher_user_id) where assigned_teacher_user_id is not null;
create index if not exists mc_assignment_service_prices_updated_by_idx on public.mc_assignment_service_prices(updated_by) where updated_by is not null;
drop policy if exists "customers read own assignment orders" on public.mc_assignment_orders;
create policy "customers read own assignment orders" on public.mc_assignment_orders for select to authenticated
using ((select auth.uid())=customer_user_id or (select auth.uid())=learner_user_id
 or (select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])));
drop policy if exists "authenticated users read enabled assignment prices" on public.mc_assignment_service_prices;
create policy "authenticated users read enabled assignment prices" on public.mc_assignment_service_prices for select to authenticated
using(enabled=true or (select public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])));
