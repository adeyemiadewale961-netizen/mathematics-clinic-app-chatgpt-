create table if not exists public.mc_drive_media (
 id uuid primary key default gen_random_uuid(),
 owner_user_id uuid not null references auth.users(id) on delete restrict,
 media_kind text not null check(media_kind in ('advert_video','profile_photo')),
 drive_file_id text not null unique,
 file_name text not null,
 mime_type text not null,
 size_bytes bigint not null check(size_bytes > 0),
 related_advert_id uuid references public.mc_adverts(id) on delete set null,
 review_status text not null default 'pending' check(review_status in ('pending','approved','rejected')),
 created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id),
 reviewed_at timestamptz,
 review_note text
);
create index if not exists mc_drive_media_owner_created_idx on public.mc_drive_media(owner_user_id,created_at desc);
alter table public.mc_drive_media enable row level security;
create policy "owners and staff can read drive media metadata" on public.mc_drive_media for select to authenticated using(owner_user_id=auth.uid() or public.mc_current_user_has_role(array['director','admin','lead']));
create policy "staff can review drive media" on public.mc_drive_media for update to authenticated using(public.mc_current_user_has_role(array['director','admin','lead'])) with check(public.mc_current_user_has_role(array['director','admin','lead']));
revoke all on public.mc_drive_media from anon, authenticated;
grant select, update on public.mc_drive_media to authenticated;
