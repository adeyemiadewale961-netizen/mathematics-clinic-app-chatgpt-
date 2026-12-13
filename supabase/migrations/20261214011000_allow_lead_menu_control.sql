do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='mc_customer_menu_layout' and policyname='mc_customer_menu_lead_manage') then
    create policy mc_customer_menu_lead_manage on public.mc_customer_menu_layout
      for all to authenticated
      using (public.mc_current_user_has_role(array['director','lead','lead_admin']::text[]))
      with check (public.mc_current_user_has_role(array['director','lead','lead_admin']::text[]));
  end if;
end $$;