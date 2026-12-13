do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='mc_customer_menu_layout' and policyname='mc_customer_menu_director_insert') then
    create policy mc_customer_menu_director_insert on public.mc_customer_menu_layout
      for insert to authenticated with check (public.mc_current_user_has_role(array['director']::text[]));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='mc_customer_menu_layout' and policyname='mc_customer_menu_director_update') then
    create policy mc_customer_menu_director_update on public.mc_customer_menu_layout
      for update to authenticated using (public.mc_current_user_has_role(array['director']::text[]))
      with check (public.mc_current_user_has_role(array['director']::text[]));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='mc_customer_menu_layout' and policyname='mc_customer_menu_director_delete') then
    create policy mc_customer_menu_director_delete on public.mc_customer_menu_layout
      for delete to authenticated using (public.mc_current_user_has_role(array['director']::text[]));
  end if;
end $$;

create or replace function public.mc_get_parent_child_learning_activity(p_since timestamptz default now()-interval '120 days')
returns table(
  child_clinic_id text,
  child_user_id uuid,
  id uuid,
  activity_type text,
  quantity integer,
  source_id text,
  occurred_at timestamptz,
  metadata jsonb
)
language sql
stable
security definer
set search_path=public
as $$
  select distinct p.child_clinic_id, child_identity.user_id,
    activity.id, activity.activity_type, activity.quantity, activity.source_id,
    activity.occurred_at, activity.metadata
  from public.mc_parent_child_links p
  join public.mc_clinic_auth_identities parent_identity
    on parent_identity.clinic_id=p.parent_clinic_id
   and parent_identity.user_id=auth.uid()
  join public.mc_clinic_auth_identities child_identity
    on child_identity.clinic_id=p.child_clinic_id
  join public.mc_learning_activity activity
    on activity.user_id=child_identity.user_id
  where activity.occurred_at>=coalesce(p_since,now()-interval '120 days')
  order by activity.occurred_at desc;
$$;
revoke all on function public.mc_get_parent_child_learning_activity(timestamptz) from public, anon;
grant execute on function public.mc_get_parent_child_learning_activity(timestamptz) to authenticated;
