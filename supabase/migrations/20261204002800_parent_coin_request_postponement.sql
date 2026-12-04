-- Mathematics Clinic: parent coin request postponement and explicit decisions.
-- SOURCE ONLY. Do not apply until reviewed and separately approved.
alter table public.mc_parent_coin_requests
  add column if not exists postponed_until timestamptz;

alter table public.mc_parent_coin_requests
  drop constraint if exists mc_parent_coin_requests_status_check;
alter table public.mc_parent_coin_requests
  add constraint mc_parent_coin_requests_status_check
  check (status in ('pending','postponed','acknowledged','accepted','fulfilled','declined','cancelled'));

create or replace function public.mc_update_parent_coin_request(
  p_parent_user_id uuid, p_request_id uuid, p_status text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_parent_id text; v_count integer;
begin
  if p_status not in ('accepted','acknowledged','declined') then
    raise exception 'Unsupported request action' using errcode = '22023';
  end if;
  select a.clinic_id into v_parent_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
  where i.user_id = p_parent_user_id and i.identity_kind = 'phone_pin'
    and a.account_role = 'parent' and a.account_status = 'active';
  if v_parent_id is null then raise exception 'A signed-in parent account is required' using errcode = '42501'; end if;
  update public.mc_parent_coin_requests
    set status = case when p_status = 'accepted' then 'accepted' else p_status end,
        postponed_until = null, updated_at = now()
    where id = p_request_id and parent_clinic_id = v_parent_id
      and status in ('pending','postponed');
  get diagnostics v_count = row_count;
  if v_count = 0 then raise exception 'Open request not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok',true,'status',p_status);
end; $$;

create or replace function public.mc_postpone_parent_coin_request(
  p_parent_user_id uuid, p_request_id uuid, p_minutes integer
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_parent_id text; v_until timestamptz; v_count integer;
begin
  if p_minutes not in (15,30,60,120,360) then
    raise exception 'Choose 15, 30, 60, 120, or 360 minutes' using errcode = '22023';
  end if;
  select a.clinic_id into v_parent_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
  where i.user_id = p_parent_user_id and i.identity_kind = 'phone_pin'
    and a.account_role = 'parent' and a.account_status = 'active';
  if v_parent_id is null then raise exception 'A signed-in parent account is required' using errcode = '42501'; end if;
  v_until := now() + make_interval(mins => p_minutes);
  update public.mc_parent_coin_requests
    set status = 'postponed', postponed_until = v_until, updated_at = now()
    where id = p_request_id and parent_clinic_id = v_parent_id
      and status in ('pending','postponed');
  get diagnostics v_count = row_count;
  if v_count = 0 then raise exception 'Open request not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('ok',true,'status','postponed','postponed_until',v_until);
end; $$;

revoke all on function public.mc_update_parent_coin_request(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.mc_postpone_parent_coin_request(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.mc_update_parent_coin_request(uuid,uuid,text) to service_role;
grant execute on function public.mc_postpone_parent_coin_request(uuid,uuid,integer) to service_role;


-- Return the reminder time so the parent screen can display postponed requests.
drop function if exists public.mc_list_parent_coin_requests(uuid);
create function public.mc_list_parent_coin_requests(p_parent_user_id uuid)
returns table (
  request_id uuid, child_clinic_id text, child_name text,
  requested_coins integer, note text, status text, created_at timestamptz,
  postponed_until timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare v_parent_id text;
begin
  select a.clinic_id into v_parent_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
  where i.user_id = p_parent_user_id and i.identity_kind = 'phone_pin'
    and a.account_role = 'parent' and a.account_status = 'active';
  if v_parent_id is null then
    raise exception 'A signed-in parent account is required' using errcode = '42501';
  end if;
  return query
  select r.id, r.child_clinic_id, child.full_name, r.requested_coins,
         r.note, r.status, r.created_at, r.postponed_until
  from public.mc_parent_coin_requests r
  join public.mc_clinic_accounts child on child.clinic_id = r.child_clinic_id
  where r.parent_clinic_id = v_parent_id
  order by r.created_at desc limit 100;
end; $$;

revoke all on function public.mc_list_parent_coin_requests(uuid) from public, anon, authenticated;
grant execute on function public.mc_list_parent_coin_requests(uuid) to service_role;
