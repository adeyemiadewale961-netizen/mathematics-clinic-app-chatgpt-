drop policy if exists "eligible teachers read anonymised assignment pool" on public.mc_assignment_orders;
create policy "eligible teachers read anonymised assignment pool" on public.mc_assignment_orders for select to authenticated
using(status in ('paid','queued')
 and customer_user_id<>(select auth.uid())
 and (select public.mc_current_user_has_role(array['teacher']))
 and exists(select 1 from public.mc_assignment_teacher_permissions p
   where p.teacher_user_id=(select auth.uid()) and p.revoked_at is null and level=any(p.allowed_levels)));
revoke all on public.mc_assignment_orders from anon,authenticated;
grant select (id,service_type,question_text,level,amount_kobo,currency,status,payment_reference,preferred_slots,teacher_alias,created_at,updated_at)
on public.mc_assignment_orders to authenticated;
