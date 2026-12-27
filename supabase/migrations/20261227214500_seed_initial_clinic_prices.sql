insert into public.mc_service_prices(service_key,currency_code,country_code,amount_minor,active)
values
('teacher_tutorial_60m','NGN','NG',100000,true),
('private_lesson_hour','NGN','NG',150000,true),
('private_lesson_half_hour','NGN','NG',75000,true),
('teacher_tutorial_join','NGN','NG',0,true)
on conflict do nothing;
