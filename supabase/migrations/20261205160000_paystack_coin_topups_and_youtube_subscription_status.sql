create table if not exists public.mc_paystack_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  request_id uuid not null,
  reference text not null unique,
  amount_kobo integer not null check (amount_kobo > 0),
  coins integer not null check (coins > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  status text not null default 'pending' check (status in ('pending','paid','failed','abandoned')),
  authorization_url text,
  access_code text,
  gateway_transaction_id text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, request_id)
);
create index if not exists mc_paystack_payments_user_created_idx
  on public.mc_paystack_payments(user_id, created_at desc);
alter table public.mc_paystack_payments enable row level security;
revoke all on public.mc_paystack_payments from anon, authenticated;
grant select on public.mc_paystack_payments to authenticated;
drop policy if exists mc_paystack_payment_owner_read on public.mc_paystack_payments;
create policy mc_paystack_payment_owner_read on public.mc_paystack_payments
  for select to authenticated using(user_id = (select auth.uid()));

create or replace function public.mc_complete_paystack_payment(
  p_reference text, p_amount_kobo integer, p_currency text,
  p_gateway_transaction_id text, p_gateway_paid_at timestamptz
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_payment public.mc_paystack_payments; v_post jsonb;
begin
  if p_reference is null or length(btrim(p_reference)) < 8 or p_amount_kobo is null
     or p_amount_kobo <= 0 or p_currency <> 'NGN' or p_gateway_transaction_id is null then
    raise exception 'Invalid verified payment details' using errcode = '22023';
  end if;
  select * into v_payment from public.mc_paystack_payments where reference=p_reference for update;
  if not found then raise exception 'Payment reference was not initialized by this application' using errcode = 'P0002'; end if;
  if v_payment.amount_kobo <> p_amount_kobo or v_payment.currency <> p_currency then
    raise exception 'Verified payment amount or currency does not match' using errcode = '22023';
  end if;
  if v_payment.status='paid' then return jsonb_build_object('ok',true,'duplicate',true,'reference',p_reference); end if;
  if v_payment.status <> 'pending' then raise exception 'Payment is not pending' using errcode = '55000'; end if;
  select public.mc_wallet_post_transaction(v_payment.user_id,v_payment.coins,'paystack_topup',
    'paystack:'||v_payment.reference,null,'paystack',v_payment.reference,
    jsonb_build_object('reference',v_payment.reference,'amount_kobo',v_payment.amount_kobo,
      'currency',v_payment.currency,'gateway_transaction_id',p_gateway_transaction_id)) into v_post;
  update public.mc_paystack_payments set status='paid',gateway_transaction_id=p_gateway_transaction_id,
    paid_at=coalesce(p_gateway_paid_at,now()),updated_at=now() where id=v_payment.id;
  return jsonb_build_object('ok',true,'duplicate',coalesce((v_post->>'duplicate')::boolean,false),
    'reference',p_reference,'coins_credited',v_payment.coins,'wallet_balance',v_post->'balance');
end; $$;
revoke all on function public.mc_complete_paystack_payment(text,integer,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.mc_complete_paystack_payment(text,integer,text,text,timestamptz) to service_role;

create table if not exists public.mc_youtube_subscription_status (
  user_id uuid primary key references auth.users(id) on delete cascade,
  channel_id text not null, is_subscribed boolean not null,
  checked_at timestamptz not null default now(), last_reminder_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.mc_youtube_subscription_status enable row level security;
revoke all on public.mc_youtube_subscription_status from anon,authenticated;
grant select on public.mc_youtube_subscription_status to authenticated;
drop policy if exists mc_youtube_subscription_owner_read on public.mc_youtube_subscription_status;
create policy mc_youtube_subscription_owner_read on public.mc_youtube_subscription_status
  for select to authenticated using(user_id=(select auth.uid()));
