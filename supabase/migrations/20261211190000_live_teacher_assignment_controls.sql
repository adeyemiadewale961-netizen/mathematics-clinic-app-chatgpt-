-- Live-class teacher requirements, persistent student-teacher assignments and booking controls.
-- Additive only: live bookings and checkout remain disabled until the complete workflow is released.

alter table public.mc_teacher_profiles
  add column if not exists lapel_microphone_owned boolean not null default false,
  add column if not exists lapel_microphone_verified_at timestamptz,
  add column if not exists lapel_microphone_verified_by uuid references auth.users(id),
  add column if not exists lapel_microphone_note text not null default '' check (length(lapel_microphone_note) <= 500);

create or replace function public.mc_require_verified_teacher_lapel_mic()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'approved' and (
    not coalesce(new.lapel_microphone_owned,false)
    or new.lapel_microphone_verified_at is null
    or new.lapel_microphone_verified_by is null
  ) then
    raise exception 'Teacher approval requires a Director-verified lapel microphone.';
  end if;
  return new;
end;
$$;
revoke all on function public.mc_require_verified_teacher_lapel_mic() from public, anon, authenticated;
drop trigger if exists mc_teacher_lapel_mic_approval_guard on public.mc_teacher_profiles;
create trigger mc_teacher_lapel_mic_approval_guard
  before insert or update of status on public.mc_teacher_profiles
  for each row execute function public.mc_require_verified_teacher_lapel_mic();

-- One active permanent teacher per learner. Director can replace or end the relationship.
create table if not exists public.mc_student_teacher_assignments (
  learner_user_id uuid primary key references auth.users(id) on delete restrict,
  teacher_user_id uuid not null references auth.users(id) on delete restrict,
  assigned_by uuid not null references auth.users(id),
  assigned_at timestamptz not null default now(),
  assignment_note text not null default '' check (length(assignment_note) <= 1000),
  active boolean not null default true,
  ended_by uuid references auth.users(id),
  ended_at timestamptz,
  end_reason text,
  check ((active and ended_at is null and ended_by is null)
      or (not active and ended_at is not null and ended_by is not null))
);
create index if not exists mc_student_teacher_assignments_teacher_idx
  on public.mc_student_teacher_assignments(teacher_user_id) where active=true;
alter table public.mc_student_teacher_assignments enable row level security;
revoke all on public.mc_student_teacher_assignments from anon, authenticated;
grant select on public.mc_student_teacher_assignments to authenticated;
create policy "learner and linked parent can view permanent teacher"
  on public.mc_student_teacher_assignments for select to authenticated
  using (learner_user_id=auth.uid()
    or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "assigned teacher can view own learner relationship"
  on public.mc_student_teacher_assignments for select to authenticated
  using (teacher_user_id=auth.uid());

create or replace function public.mc_validate_permanent_teacher_assignment()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare teacher_status text;
begin
  if new.active then
    select status into teacher_status from public.mc_teacher_profiles where user_id=new.teacher_user_id;
    if teacher_status is distinct from 'approved' then
      raise exception 'A permanent student teacher must be an approved Clinic teacher.';
    end if;
    if new.learner_user_id = new.teacher_user_id then
      raise exception 'A teacher cannot be assigned to themselves as a learner.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.mc_validate_permanent_teacher_assignment() from public, anon, authenticated;
drop trigger if exists mc_student_teacher_assignment_guard on public.mc_student_teacher_assignments;
create trigger mc_student_teacher_assignment_guard
  before insert or update on public.mc_student_teacher_assignments
  for each row execute function public.mc_validate_permanent_teacher_assignment();

-- Director-controlled live booking policy. Prices are per 30-minute session.
create table if not exists public.mc_live_session_settings (
  singleton boolean primary key default true check (singleton),
  price_per_30_min_kobo integer not null default 50000 check (price_per_30_min_kobo between 100 and 100000000),
  public_booking_cutoff time not null default '22:00',
  slot_interval_minutes smallint not null default 30 check (slot_interval_minutes=30),
  warning_minutes smallint not null default 5 check (warning_minutes=5),
  gentle_warning_enabled boolean not null default true,
  director_observation_enabled boolean not null default false,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.mc_live_session_settings(singleton)
values (true) on conflict (singleton) do nothing;
alter table public.mc_live_session_settings enable row level security;
revoke all on public.mc_live_session_settings from anon, authenticated;
grant select, update on public.mc_live_session_settings to authenticated;
create policy "director manages live session settings"
  on public.mc_live_session_settings for all to authenticated
  using (public.mc_current_user_has_role(array['director']))
  with check (public.mc_current_user_has_role(array['director']));

-- Store the agreed price on each booking so later price changes never alter an existing booking.
alter table public.mc_live_session_bookings
  add column if not exists price_per_30_min_kobo integer,
  add column if not exists total_amount_kobo integer,
  add column if not exists permanent_teacher_user_id uuid references auth.users(id) on delete set null,
  add column if not exists teacher_change_reason text,
  add column if not exists director_observation_consented_at timestamptz,
  add column if not exists teacher_observation_notice_accepted_at timestamptz,
  add column if not exists customer_observation_notice_accepted_at timestamptz,
  add column if not exists slot_warning_sent_at timestamptz;

-- Every offered/assigned live teacher must have both approved profile and Director trust.
create or replace function public.mc_enforce_trusted_live_teacher()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare teacher_status text; mic_verified timestamptz; mic_owned boolean;
begin
  if tg_table_name = 'mc_live_session_bookings' then
    if new.assigned_teacher_user_id is not null then
      select status,lapel_microphone_owned,lapel_microphone_verified_at
        into teacher_status,mic_owned,mic_verified
        from public.mc_teacher_profiles where user_id=new.assigned_teacher_user_id;
      if teacher_status is distinct from 'approved' or not coalesce(mic_owned,false) or mic_verified is null then
        raise exception 'Live teaching requires an approved teacher with a Director-verified lapel microphone.';
      end if;
      if not exists (select 1 from public.mc_trusted_live_teachers t
        where t.teacher_user_id=new.assigned_teacher_user_id and t.trusted=true and t.revoked_at is null) then
        raise exception 'Live sessions may only be assigned to a Director-trusted teacher.';
      end if;
    end if;
  elsif tg_table_name = 'mc_live_session_teacher_offers' then
    if new.offer_status <> 'withdrawn' then
      select status,lapel_microphone_owned,lapel_microphone_verified_at
        into teacher_status,mic_owned,mic_verified
        from public.mc_teacher_profiles where user_id=new.teacher_user_id;
      if teacher_status is distinct from 'approved' or not coalesce(mic_owned,false) or mic_verified is null then
        raise exception 'Live-session offers require an approved teacher with a Director-verified lapel microphone.';
      end if;
      if not exists (select 1 from public.mc_trusted_live_teachers t
        where t.teacher_user_id=new.teacher_user_id and t.trusted=true and t.revoked_at is null) then
        raise exception 'Live-session offers may only be sent to Director-trusted teachers.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Enforce local Nigerian half-hour starts and the Director-configured public cutoff.
create or replace function public.mc_validate_live_booking_slots()
returns trigger language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare settings public.mc_live_session_settings%rowtype; slot_text text; local_slot timestamp;
begin
  select * into settings from public.mc_live_session_settings where singleton=true;
  if jsonb_typeof(new.preferred_slots) <> 'array'
     or jsonb_array_length(new.preferred_slots) not between 1 and 6 then
    raise exception 'Choose between one and six preferred live-session slots.';
  end if;
  for slot_text in select jsonb_array_elements_text(new.preferred_slots) loop
    begin
      local_slot := (slot_text::timestamptz at time zone 'Africa/Lagos');
    exception when others then
      raise exception 'Each preferred slot must be a valid date and time.';
    end;
    if slot_text::timestamptz <= now() then
      raise exception 'Live-session preferred times must be in the future.';
    end if;
    if extract(minute from local_slot)::integer not in (0,30)
       or extract(second from local_slot) <> 0 then
      raise exception 'Live sessions must start on the hour or half-hour.';
    end if;
    if local_slot::time > settings.public_booking_cutoff then
      raise exception 'Public live-session bookings close at the configured cutoff.';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.mc_validate_live_booking_slots() from public, anon, authenticated;
drop trigger if exists mc_live_booking_slot_grid_guard on public.mc_live_session_bookings;
create trigger mc_live_booking_slot_grid_guard
  before insert or update of preferred_slots on public.mc_live_session_bookings
  for each row execute function public.mc_validate_live_booking_slots();

-- Ensure live pricing begins at the Director's chosen launch rate, while service remains disabled.
update public.mc_assignment_service_prices
set amount_kobo=50000,enabled=false,updated_at=now()
where service_type='live';
