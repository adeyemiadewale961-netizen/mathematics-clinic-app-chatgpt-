insert into public.mc_pricing_services(service_key,display_name,description,billing_unit)
values('private_lesson_monthly','Private lesson monthly package','Monthly online private lesson package. Director-configurable independently per currency.','per_month')
on conflict(service_key) do nothing;
insert into public.mc_service_prices(service_key,currency_code,country_code,amount_minor,active)
values('private_lesson_monthly','NGN','NG',1200000,true)
on conflict do nothing;
