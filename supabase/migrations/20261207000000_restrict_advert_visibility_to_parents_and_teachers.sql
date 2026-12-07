alter table public.mc_app_settings
  add column if not exists student_adverts_enabled boolean not null default false,
  add column if not exists parent_teacher_adverts_enabled boolean not null default true;

update public.mc_app_settings
set student_adverts_enabled = false,
    parent_teacher_adverts_enabled = true,
    home_advert_strip_enabled = true,
    updated_at = now()
where id = true;

drop policy if exists "adverts visible to owner and staff" on public.mc_adverts;
create policy "adverts visible to parents teachers and staff"
on public.mc_adverts
for select
to authenticated
using (
  public.mc_current_user_has_role(array['director','lead','admin'])
  or (
    public.mc_current_user_has_role(array['teacher'])
    and status in ('approved','scheduled','published')
    and audience in ('all','teachers','tp','ts')
  )
  or (
    public.mc_current_user_has_role(array['parent'])
    and status in ('approved','scheduled','published')
    and audience in ('all','parents','tp','sp')
  )
);

drop policy if exists "members request adverts" on public.mc_adverts;
create policy "parents and teachers request adverts"
on public.mc_adverts
for insert
to authenticated
with check (
  owner_user_id = (select auth.uid())
  and public.mc_current_user_has_role(array['parent','teacher'])
);

alter table public.mc_adverts enable row level security;
