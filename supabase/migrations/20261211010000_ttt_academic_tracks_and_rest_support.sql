alter table public.mc_clinic_accounts
  add column if not exists academic_track text
  check (academic_track is null or academic_track in ('Science','Commercial','Arts'));

alter table public.user_profiles
  add column if not exists academic_track text
  check (academic_track is null or academic_track in ('Science','Commercial','Arts'));

create or replace function public.mc_register_phone_pin_account_with_track(
  p_user_id uuid,
  p_role text,
  p_full_name text,
  p_phone text,
  p_email text,
  p_gender text,
  p_salutation text,
  p_age smallint,
  p_birth_year smallint,
  p_birth_day smallint,
  p_birth_month smallint,
  p_academic_level smallint,
  p_academic_track text,
  p_state text,
  p_country text,
  p_pin_hash text
)
returns jsonb
language plpgsql
security definer
set search_path=''
as $$
declare
  v_result jsonb;
  v_track text;
  v_clinic_id text;
begin
  if p_role = 'student' and p_academic_level = 3 then
    if p_academic_track not in ('Science','Commercial','Arts') then
      raise exception 'Level 3 students must choose Science, Commercial or Arts'
        using errcode='22023';
    end if;
    v_track := p_academic_track;
  else
    if p_academic_track is not null then
      raise exception 'Academic track is only valid for Level 3 student accounts'
        using errcode='22023';
    end if;
    v_track := null;
  end if;

  v_result := public.mc_register_phone_pin_account(
    p_user_id, p_role, p_full_name, p_phone, p_email, p_gender,
    p_salutation, p_age, p_birth_year, p_birth_day, p_birth_month,
    p_academic_level, p_state, p_country, p_pin_hash
  );
  v_clinic_id := v_result ->> 'clinic_id';

  update public.mc_clinic_accounts
    set academic_track = v_track
    where clinic_id = v_clinic_id;
  update public.user_profiles
    set academic_track = v_track
    where user_id = p_user_id;

  return v_result;
end;
$$;

revoke all on function public.mc_register_phone_pin_account_with_track(
  uuid,text,text,text,text,text,text,smallint,smallint,smallint,smallint,smallint,text,text,text,text
) from public, anon, authenticated;
grant execute on function public.mc_register_phone_pin_account_with_track(
  uuid,text,text,text,text,text,text,smallint,smallint,smallint,smallint,smallint,text,text,text,text
) to service_role;

drop function if exists public.mc_ttt_list_children();
create function public.mc_ttt_list_children()
returns table(
  child_user_id uuid,
  clinic_id text,
  full_name text,
  academic_level smallint,
  academic_track text
)
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  v_parent_clinic_id text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode='42501';
  end if;

  select a.clinic_id into v_parent_clinic_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
  where i.user_id=auth.uid()
    and i.identity_kind='phone_pin'
    and a.account_role='parent'
    and a.account_status='active'
  limit 1;

  if v_parent_clinic_id is null then
    raise exception 'Parent account required' using errcode='42501';
  end if;

  return query
  select ci.user_id,c.clinic_id,c.full_name,c.academic_level,c.academic_track
  from public.mc_parent_child_links l
  join public.mc_clinic_accounts c
    on c.clinic_id=l.child_clinic_id and c.account_status='active'
  join public.mc_clinic_auth_identities ci
    on ci.clinic_id=c.clinic_id and ci.identity_kind='phone_pin'
  where l.parent_clinic_id=v_parent_clinic_id
  order by c.full_name;
end;
$$;

revoke all on function public.mc_ttt_list_children() from public,anon;
grant execute on function public.mc_ttt_list_children() to authenticated;


-- Persist each person's weekly day/night rest totals for future reporting.
-- The source of truth remains the saved hourly TTT slots.
create table if not exists public.mc_ttt_rest_summary (
  user_id uuid not null references auth.users(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  day_rest_hours smallint not null default 0 check (day_rest_hours between 0 and 12),
  night_rest_hours smallint not null default 0 check (night_rest_hours between 0 and 12),
  total_rest_hours smallint not null default 0 check (total_rest_hours between 0 and 24),
  updated_at timestamptz not null default now(),
  primary key (user_id, day_of_week),
  check (total_rest_hours = day_rest_hours + night_rest_hours)
);

alter table public.mc_ttt_rest_summary enable row level security;
revoke all on table public.mc_ttt_rest_summary from anon, authenticated;
grant select on table public.mc_ttt_rest_summary to authenticated;
drop policy if exists "Users can read their own TTT rest summary" on public.mc_ttt_rest_summary;
create policy "Users can read their own TTT rest summary"
  on public.mc_ttt_rest_summary for select to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.mc_ttt_refresh_rest_summary(p_user_id uuid, p_day smallint)
returns void
language plpgsql
security definer
set search_path=''
as $$
begin
  if p_user_id is null or p_day not between 0 and 6 then
    return;
  end if;

  insert into public.mc_ttt_rest_summary(
    user_id, day_of_week, day_rest_hours, night_rest_hours, total_rest_hours, updated_at
  )
  select
    p_user_id,
    p_day,
    count(*) filter (where s.hour_of_day >= 6 and s.hour_of_day < 18)::smallint,
    count(*) filter (where s.hour_of_day >= 18 or s.hour_of_day < 6)::smallint,
    count(*)::smallint,
    now()
  from public.mc_ttt_slots s
  where s.user_id = p_user_id
    and s.day_of_week = p_day
    and s.enabled
    and lower(btrim(s.activity)) in ('rest','sleep','nap')
  on conflict (user_id, day_of_week) do update set
    day_rest_hours = excluded.day_rest_hours,
    night_rest_hours = excluded.night_rest_hours,
    total_rest_hours = excluded.total_rest_hours,
    updated_at = now();
end;
$$;

create or replace function public.mc_ttt_rest_summary_on_slot_change()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.mc_ttt_refresh_rest_summary(old.user_id, old.day_of_week);
    return old;
  end if;

  if tg_op = 'UPDATE'
    and (old.user_id is distinct from new.user_id
      or old.day_of_week is distinct from new.day_of_week) then
    perform public.mc_ttt_refresh_rest_summary(old.user_id, old.day_of_week);
  end if;

  perform public.mc_ttt_refresh_rest_summary(new.user_id, new.day_of_week);
  return new;
end;
$$;

drop trigger if exists mc_ttt_slots_refresh_rest_summary on public.mc_ttt_slots;
create trigger mc_ttt_slots_refresh_rest_summary
  after insert or update or delete on public.mc_ttt_slots
  for each row execute function public.mc_ttt_rest_summary_on_slot_change();

revoke all on function public.mc_ttt_refresh_rest_summary(uuid,smallint) from public,anon,authenticated;
revoke all on function public.mc_ttt_rest_summary_on_slot_change() from public,anon,authenticated;

-- Backfill the current weekly TTT templates.
insert into public.mc_ttt_rest_summary(
  user_id, day_of_week, day_rest_hours, night_rest_hours, total_rest_hours, updated_at
)
select
  s.user_id,
  s.day_of_week,
  count(*) filter (where s.hour_of_day >= 6 and s.hour_of_day < 18)::smallint,
  count(*) filter (where s.hour_of_day >= 18 or s.hour_of_day < 6)::smallint,
  count(*)::smallint,
  now()
from public.mc_ttt_slots s
where s.enabled and lower(btrim(s.activity)) in ('rest','sleep','nap')
group by s.user_id, s.day_of_week
on conflict (user_id, day_of_week) do update set
  day_rest_hours = excluded.day_rest_hours,
  night_rest_hours = excluded.night_rest_hours,
  total_rest_hours = excluded.total_rest_hours,
  updated_at = now();

create or replace function public.mc_ttt_get_child_rest_summary(p_child_user_id uuid)
returns table(
  day_of_week smallint,
  day_rest_hours smallint,
  night_rest_hours smallint,
  total_rest_hours smallint,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  v_parent_clinic_id text;
  v_child_clinic_id text;
begin
  if auth.uid() is null then
    raise exception 'Sign in required' using errcode='42501';
  end if;

  select a.clinic_id into v_parent_clinic_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
  where i.user_id=auth.uid()
    and i.identity_kind='phone_pin'
    and a.account_role='parent'
    and a.account_status='active'
  limit 1;

  select c.clinic_id into v_child_clinic_id
  from public.mc_clinic_auth_identities i
  join public.mc_clinic_accounts c on c.clinic_id=i.clinic_id
  where i.user_id=p_child_user_id
    and i.identity_kind='phone_pin'
    and c.account_role='student'
    and c.account_status='active'
  limit 1;

  if v_parent_clinic_id is null or v_child_clinic_id is null or not exists(
    select 1 from public.mc_parent_child_links l
    where l.parent_clinic_id=v_parent_clinic_id
      and l.child_clinic_id=v_child_clinic_id
  ) then
    raise exception 'This child is not linked to your parent account' using errcode='42501';
  end if;

  return query
  select r.day_of_week,r.day_rest_hours,r.night_rest_hours,r.total_rest_hours,r.updated_at
  from public.mc_ttt_rest_summary r
  where r.user_id=p_child_user_id
  order by r.day_of_week;
end;
$$;

revoke all on function public.mc_ttt_get_child_rest_summary(uuid) from public,anon;
grant execute on function public.mc_ttt_get_child_rest_summary(uuid) to authenticated;
