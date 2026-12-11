-- Correct lapel-microphone policy: required for video capture only, not all teachers.
-- Audio-only live teaching and picture-solution work remain available without a lapel mic.
alter table public.mc_live_session_bookings
  add column if not exists media_mode text not null default 'audio'
    check (media_mode in ('audio','video'));

-- A lapel microphone must not be a universal teacher-approval condition.
drop trigger if exists mc_teacher_lapel_mic_approval_guard on public.mc_teacher_profiles;

-- Preserve Director trust and teacher approval for all live sessions; enforce equipment
-- only when the booking is explicitly a live-video session.
create or replace function public.mc_enforce_trusted_live_teacher()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  teacher_status text;
  mic_verified timestamptz;
  mic_owned boolean;
  booking_media_mode text;
begin
  if tg_table_name = 'mc_live_session_bookings' then
    if new.assigned_teacher_user_id is not null then
      select status, lapel_microphone_owned, lapel_microphone_verified_at
        into teacher_status, mic_owned, mic_verified
        from public.mc_teacher_profiles
        where user_id = new.assigned_teacher_user_id;

      if teacher_status is distinct from 'approved' then
        raise exception 'Live teaching requires an approved Clinic teacher.';
      end if;
      if new.media_mode = 'video'
         and (not coalesce(mic_owned, false) or mic_verified is null) then
        raise exception 'Live-video teaching requires a Director-verified lapel microphone.';
      end if;
      if not exists (
        select 1 from public.mc_trusted_live_teachers t
        where t.teacher_user_id = new.assigned_teacher_user_id
          and t.trusted = true and t.revoked_at is null
      ) then
        raise exception 'Live sessions may only be assigned to a Director-trusted teacher.';
      end if;
    end if;
  elsif tg_table_name = 'mc_live_session_teacher_offers' then
    if new.offer_status <> 'withdrawn' then
      select b.media_mode
        into booking_media_mode
        from public.mc_live_session_bookings b
        where b.id = new.booking_id;

      select status, lapel_microphone_owned, lapel_microphone_verified_at
        into teacher_status, mic_owned, mic_verified
        from public.mc_teacher_profiles
        where user_id = new.teacher_user_id;

      if teacher_status is distinct from 'approved' then
        raise exception 'Live-session offers require an approved Clinic teacher.';
      end if;
      if booking_media_mode = 'video'
         and (not coalesce(mic_owned, false) or mic_verified is null) then
        raise exception 'Live-video offers require a Director-verified lapel microphone.';
      end if;
      if not exists (
        select 1 from public.mc_trusted_live_teachers t
        where t.teacher_user_id = new.teacher_user_id
          and t.trusted = true and t.revoked_at is null
      ) then
        raise exception 'Live-session offers may only be sent to a Director-trusted teacher.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

comment on column public.mc_live_session_bookings.media_mode is
  'Audio-only is the default. Video mode requires the assigned teacher to have a Director-verified lapel microphone.';
