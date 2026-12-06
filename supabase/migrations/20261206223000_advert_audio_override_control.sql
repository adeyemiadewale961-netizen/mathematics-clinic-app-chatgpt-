alter table public.mc_adverts
  add column if not exists audio_override_enabled boolean not null default false,
  add column if not exists audio_override_enabled_by uuid references auth.users(id) on delete set null,
  add column if not exists audio_override_enabled_at timestamptz,
  add column if not exists youtube_video_id text;

create or replace function public.mc_set_advert_audio_override(
  p_advert_id uuid,
  p_enabled boolean
)
returns boolean
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_updated uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign-in required.' using errcode = '42501';
  end if;

  if not public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']::text[]) then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;

  if p_enabled and not exists (
    select 1
    from public.mc_drive_media m
    where m.related_advert_id = p_advert_id
      and m.media_kind = 'advert_video'
      and m.review_status = 'approved'
  ) then
    raise exception 'Approve the advert video in Drive media review before enabling its audio.' using errcode = '22023';
  end if;

  update public.mc_adverts
  set audio_override_enabled = p_enabled,
      audio_override_enabled_by = case when p_enabled then auth.uid() else null end,
      audio_override_enabled_at = case when p_enabled then now() else null end,
      updated_at = now()
  where id = p_advert_id
  returning id into v_updated;

  if v_updated is null then
    raise exception 'Advert not found.' using errcode = 'P0002';
  end if;

  return true;
end;
$$;

revoke all on function public.mc_set_advert_audio_override(uuid, boolean) from public;
revoke all on function public.mc_set_advert_audio_override(uuid, boolean) from anon;
grant execute on function public.mc_set_advert_audio_override(uuid, boolean) to authenticated;

comment on column public.mc_adverts.audio_override_enabled is
  'Explicit staff-controlled per-advert sound override. Defaults off; never enabled automatically.';
comment on column public.mc_adverts.youtube_video_id is
  'YouTube video ID associated with this advert after the approved media is published.';
