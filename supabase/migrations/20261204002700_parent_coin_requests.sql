-- Mathematics Clinic: student requests for a parent to purchase coins.
-- SOURCE ONLY. Do not apply until reviewed and separately approved.
-- This records requests only; it does not credit coins or charge a payment method.
create table if not exists public.mc_parent_coin_requests (
  id uuid primary key default gen_random_uuid(),
  child_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  parent_clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  requested_coins integer not null check (requested_coins between 1 and 100000),
  note text not null default '' check (length(note) <= 300),
  status text not null default 'pending'
    check (status in ('pending','acknowledged','fulfilled','declined','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  fulfilled_at timestamptz,
  constraint mc_parent_coin_requests_not_self check (child_clinic_id <> parent_clinic_id)
);
create index if not exists mc_parent_coin_requests_parent_idx
  on public.mc_parent_coin_requests(parent_clinic_id, status, created_at desc);
create index if not exists mc_parent_coin_requests_child_idx
  on public.mc_parent_coin_requests(child_clinic_id, created_at desc);
alter table public.mc_parent_coin_requests enable row level security;
revoke all on public.mc_parent_coin_requests from public, anon, authenticated;
grant all on public.mc_parent_coin_requests to service_role;

create or replace function public.mc_create_parent_coin_request(
  p_student_user_id uuid, p_requested_coins integer, p_note text default ''
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_child_id text; v_parent_id text; v_request public.mc_parent_coin_requests;
begin
  if p_requested_coins is null or p_requested_coins not between 1 and 100000
     or length(coalesce(p_note,'')) > 300 then
    raise exception 'Enter a valid coin amount and a note of at most 300 characters' using errcode = '22023';
  end if;
  select a.clinic_id, link.parent_clinic_id into v_child_id, v_parent_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
  join public.mc_parent_child_links link on link.child_clinic_id = a.clinic_id
  where i.user_id = p_student_user_id and i.identity_kind = 'phone_pin'
    and a.account_role = 'student' and a.account_status = 'active';
  if v_child_id is null or v_parent_id is null then
    raise exception 'Add your parent phone number in your profile before requesting coins' using errcode = 'P0002';
  end if;
  insert into public.mc_parent_coin_requests(child_clinic_id,parent_clinic_id,requested_coins,note)
  values(v_child_id,v_parent_id,p_requested_coins,btrim(coalesce(p_note,'')))
  returning * into v_request;
  return jsonb_build_object('ok',true,'request_id',v_request.id,'status',v_request.status);
end; $$;

create or replace function public.mc_list_parent_coin_requests(p_parent_user_id uuid)
returns table (
  request_id uuid, child_clinic_id text, child_name text,
  requested_coins integer, note text, status text, created_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare v_parent_id text;
begin
  select a.clinic_id into v_parent_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
  where i.user_id = p_parent_user_id and i.identity_kind = 'phone_pin'
    and a.account_role = 'parent' and a.account_status = 'active';
  if v_parent_id is null then raise exception 'A signed-in parent account is required' using errcode = '42501'; end if;
  return query
  select r.id, r.child_clinic_id, child.full_name, r.requested_coins,
         r.note, r.status, r.created_at
  from public.mc_parent_coin_requests r
  join public.mc_clinic_accounts child on child.clinic_id = r.child_clinic_id
  where r.parent_clinic_id = v_parent_id
  order by r.created_at desc limit 100;
end; $$;

create or replace function public.mc_update_parent_coin_request(
  p_parent_user_id uuid, p_request_id uuid, p_status text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_parent_id text; v_count integer;
begin
  if p_status not in ('acknowledged','declined') then
    raise exception 'Unsupported request action' using errcode = '22023';
  end if;
  select a.clinic_id into v_parent_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
  where i.user_id = p_parent_user_id and i.identity_kind = 'phone_pin'
    and a.account_role = 'parent' and a.account_status = 'active';
  if v_parent_id is null then raise exception 'A signed-in parent account is required' using errcode = '42501'; end if;
  update public.mc_parent_coin_requests
    set status = p_status, updated_at = now()
    where id = p_request_id and parent_clinic_id = v_parent_id and status = 'pending';
  get diagnostics v_count = row_count;
  if v_count = 0 then raise exception 'Pending request not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok',true,'status',p_status);
end; $$;

create or replace function public.mc_cancel_parent_coin_request(
  p_student_user_id uuid, p_request_id uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_child_id text; v_count integer;
begin
  select a.clinic_id into v_child_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
  where i.user_id = p_student_user_id and i.identity_kind = 'phone_pin'
    and a.account_role = 'student' and a.account_status = 'active';
  if v_child_id is null then raise exception 'A signed-in student account is required' using errcode = '42501'; end if;
  update public.mc_parent_coin_requests
    set status = 'cancelled', updated_at = now()
    where id = p_request_id and child_clinic_id = v_child_id and status = 'pending';
  get diagnostics v_count = row_count;
  if v_count = 0 then raise exception 'Pending request not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok',true,'status','cancelled');
end; $$;

revoke all on function public.mc_create_parent_coin_request(uuid,integer,text) from public,anon,authenticated;
revoke all on function public.mc_list_parent_coin_requests(uuid) from public,anon,authenticated;
revoke all on function public.mc_update_parent_coin_request(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.mc_cancel_parent_coin_request(uuid,uuid) from public,anon,authenticated;
grant execute on function public.mc_create_parent_coin_request(uuid,integer,text) to service_role;
grant execute on function public.mc_list_parent_coin_requests(uuid) to service_role;
grant execute on function public.mc_update_parent_coin_request(uuid,uuid,text) to service_role;
grant execute on function public.mc_cancel_parent_coin_request(uuid,uuid) to service_role;

comment on table public.mc_parent_coin_requests is
  'Private requests for a linked parent to purchase coins for a student. A request never credits a wallet; a verified payment flow must do that separately.';
