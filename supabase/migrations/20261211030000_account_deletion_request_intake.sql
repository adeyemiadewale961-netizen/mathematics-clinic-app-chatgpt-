-- Account deletion request intake. Permanent deletion is completed only after
-- dependent educational, safeguarding, audit and financial records are reviewed.
create table if not exists public.mc_account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  clinic_id text not null references public.mc_clinic_accounts(clinic_id) on delete restrict,
  requester_user_id uuid references auth.users(id) on delete set null,
  request_channel text not null check (request_channel in ('in_app','web')),
  status text not null default 'pending'
    check (status in ('pending','reviewing','completed','denied')),
  requested_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  completed_at timestamptz,
  admin_note text check (admin_note is null or char_length(admin_note) <= 1000),
  constraint mc_account_deletion_request_resolution_check check (
    (status in ('completed','denied') and reviewed_at is not null and reviewed_by is not null)
    or (status in ('pending','reviewing') and completed_at is null)
  )
);
create unique index if not exists mc_account_deletion_one_open_request_per_clinic
  on public.mc_account_deletion_requests(clinic_id)
  where status in ('pending','reviewing');
create index if not exists mc_account_deletion_queue_idx
  on public.mc_account_deletion_requests(status, requested_at desc);
alter table public.mc_account_deletion_requests enable row level security;
revoke all on public.mc_account_deletion_requests from public, anon, authenticated;
grant all on public.mc_account_deletion_requests to service_role;
comment on table public.mc_account_deletion_requests is
  'Private queue of identity-verified account deletion requests. Permanent deletion is handled only after dependent record-retention and anonymisation checks.';


-- Extend the existing atomic auth throttler for public and in-app deletion requests.
alter table public.mc_auth_request_limits
  drop constraint if exists mc_auth_request_limits_action_check;
alter table public.mc_auth_request_limits
  add constraint mc_auth_request_limits_action_check check (
    action in (
      'phone_login_identifier',
      'phone_login_ip',
      'phone_registration_identifier',
      'phone_registration_ip',
      'account_delete_request',
      'account_delete_request_ip',
      'account_delete_request_account'
    )
  );

create or replace function public.mc_consume_auth_rate_limit(
  p_bucket_hash text,
  p_action text,
  p_max_attempts integer,
  p_window_seconds integer
)
returns table(allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_row public.mc_auth_request_limits%rowtype;
  v_now timestamptz := now();
begin
  if p_bucket_hash !~ '^[0-9a-f]{64}$'
     or p_action not in (
       'phone_login_identifier',
       'phone_login_ip',
       'phone_registration_identifier',
       'phone_registration_ip',
       'account_delete_request',
       'account_delete_request_ip',
       'account_delete_request_account'
     )
     or p_max_attempts < 1 or p_max_attempts > 1000
     or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate-limit request' using errcode = '22023';
  end if;

  insert into public.mc_auth_request_limits(bucket_hash, action, attempts, window_started_at, updated_at)
  values (p_bucket_hash, p_action, 0, v_now, v_now)
  on conflict (bucket_hash) do nothing;

  select * into v_row
  from public.mc_auth_request_limits
  where bucket_hash = p_bucket_hash
  for update;

  if v_row.action <> p_action then
    raise exception 'Rate-limit bucket action mismatch' using errcode = '22023';
  end if;

  if v_row.blocked_until is not null and v_row.blocked_until > v_now then
    return query select false, greatest(1, ceil(extract(epoch from (v_row.blocked_until-v_now)))::integer);
    return;
  end if;

  if v_row.window_started_at <= v_now - make_interval(secs => p_window_seconds) then
    update public.mc_auth_request_limits
      set attempts=1, window_started_at=v_now, blocked_until=null, updated_at=v_now
      where bucket_hash=p_bucket_hash;
    return query select true, 0;
    return;
  end if;

  if v_row.attempts >= p_max_attempts then
    update public.mc_auth_request_limits
      set blocked_until=v_row.window_started_at + make_interval(secs => p_window_seconds), updated_at=v_now
      where bucket_hash=p_bucket_hash;
    return query select false, greatest(1, ceil(extract(epoch from (v_row.window_started_at + make_interval(secs => p_window_seconds)-v_now)))::integer);
    return;
  end if;

  update public.mc_auth_request_limits
    set attempts=attempts+1, updated_at=v_now
    where bucket_hash=p_bucket_hash;
  return query select true, 0;
end;
$function$;
