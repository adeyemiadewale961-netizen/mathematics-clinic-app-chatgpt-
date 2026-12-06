-- Atomic server-side rate limits for public Clinic phone/PIN endpoints.
-- Source-only on the development branch. Review and apply to staging before deployment.
create table if not exists public.mc_auth_request_limits (
  bucket_hash text primary key check (bucket_hash ~ '^[0-9a-f]{64}$'),
  action text not null check (action in ('phone_login_identifier','phone_login_ip','phone_registration_identifier','phone_registration_ip')),
  attempts integer not null default 0 check (attempts >= 0),
  window_started_at timestamptz not null default now(),
  blocked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.mc_auth_request_limits enable row level security;
revoke all on public.mc_auth_request_limits from public, anon, authenticated;
grant all on public.mc_auth_request_limits to service_role;
create index if not exists mc_auth_request_limits_updated_idx
  on public.mc_auth_request_limits(updated_at);

create or replace function public.mc_consume_auth_rate_limit(
  p_bucket_hash text,
  p_action text,
  p_max_attempts integer,
  p_window_seconds integer
) returns table(allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.mc_auth_request_limits%rowtype;
  v_now timestamptz := now();
begin
  if p_bucket_hash !~ '^[0-9a-f]{64}$'
     or p_action not in ('phone_login_identifier','phone_login_ip','phone_registration_identifier','phone_registration_ip')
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
$$;

revoke all on function public.mc_consume_auth_rate_limit(text,text,integer,integer) from public, anon, authenticated;
grant execute on function public.mc_consume_auth_rate_limit(text,text,integer,integer) to service_role;

comment on table public.mc_auth_request_limits is
  'Private hashed request buckets for public Clinic authentication endpoints; contains no raw phone numbers, emails, IP addresses, or PINs.';
