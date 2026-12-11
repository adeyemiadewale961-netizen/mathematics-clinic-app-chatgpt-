drop policy if exists "authenticated users read enabled assignment prices" on public.mc_assignment_service_prices;
create policy "authenticated users read assignment price settings" on public.mc_assignment_service_prices
for select to authenticated using(true);
