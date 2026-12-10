-- Shared, Director-controlled customer Home menu order.
create table if not exists public.mc_customer_menu_layout (
  menu_key text primary key check (menu_key in ('home_tiles')),
  item_order text[] not null default '{}',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.mc_customer_menu_layout enable row level security;
revoke all on public.mc_customer_menu_layout from anon, authenticated;
grant select on public.mc_customer_menu_layout to authenticated;
grant all on public.mc_customer_menu_layout to service_role;

insert into public.mc_admin_permission_catalog(permission_key,department_key,display_name,description,sensitive)
values ('operations_security.manage_customer_menu','operations_security','Arrange customer menus','Change the order of customer-facing Home menu tiles.',false)
on conflict(permission_key) do update set department_key=excluded.department_key,display_name=excluded.display_name,description=excluded.description,sensitive=excluded.sensitive,active=true;

do $$ begin
  alter publication supabase_realtime add table public.mc_customer_menu_layout;
exception when duplicate_object then null;
end $$;
