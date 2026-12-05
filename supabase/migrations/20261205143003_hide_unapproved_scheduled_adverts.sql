drop policy if exists "adverts visible to owner and staff" on public.mc_adverts;
create policy "adverts visible to owner and staff" on public.mc_adverts for select to authenticated
using(owner_user_id=auth.uid() or status in ('approved','published') or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
