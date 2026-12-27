alter table public.mc_assignment_orders
  add column if not exists amount_minor bigint;
update public.mc_assignment_orders
set amount_minor = amount_kobo
where amount_minor is null;
alter table public.mc_assignment_orders
  add constraint mc_assignment_orders_amount_minor_nonnegative
  check (amount_minor is null or amount_minor >= 0);
comment on column public.mc_assignment_orders.amount_minor is
  'Amount in the smallest unit of the row currency. Use this for all currencies; amount_kobo is retained for legacy compatibility.';
