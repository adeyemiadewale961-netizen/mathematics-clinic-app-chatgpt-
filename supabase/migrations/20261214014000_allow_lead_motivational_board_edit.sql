do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='mc_motivational_messages' and policyname='mc_motivation_lead_manage') then
    create policy mc_motivation_lead_manage on public.mc_motivational_messages
      for all to authenticated
      using (public.mc_current_user_has_role(array['director','lead','lead_admin']::text[]))
      with check (public.mc_current_user_has_role(array['director','lead','lead_admin']::text[]));
  end if;
end $$;