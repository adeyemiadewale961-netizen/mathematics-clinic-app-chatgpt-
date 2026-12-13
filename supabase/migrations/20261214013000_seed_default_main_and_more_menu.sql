insert into public.mc_customer_menu_layout(menu_key,item_order,updated_by) values
('main',array['home','lessons','competitions','difficult','progress','leaderboard']::text[],null),
('more',array['assignments','chat','counselor','sponsor','guide','notifications','ttt']::text[],null)
on conflict(menu_key) do nothing;