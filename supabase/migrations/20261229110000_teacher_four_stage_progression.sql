create or replace function public.mc_teacher_stage(p_user_id uuid default auth.uid())
returns smallint
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (
      select 1
      from public.mc_teacher_profiles p
      join public.mc_clinic_auth_identities i on i.user_id = p.user_id
      join public.mc_clinic_accounts a on a.clinic_id = i.clinic_id
      where p.user_id = p_user_id
        and a.account_role = 'teacher'
        and a.account_status = 'active'
        and p.status = 'approved'
    ) then 4::smallint
    when exists (
      select 1 from public.mc_teacher_profiles p
      where p.user_id = p_user_id and p.application_submitted_at is not null
    ) then 3::smallint
    when exists (
      select 1 from public.mc_competition_entries e
      where e.user_id = p_user_id
        and coalesce(e.entry_status, '') not in ('withdrawn','cancelled','rejected')
    ) or exists (
      select 1 from public.mc_local_competition_attempts a
      where a.user_id = p_user_id
        and coalesce(a.status, '') not in ('cancelled','abandoned')
    ) then 2::smallint
    else 1::smallint
  end;
$$;
revoke all on function public.mc_teacher_stage(uuid) from public;
grant execute on function public.mc_teacher_stage(uuid) to authenticated, service_role;
comment on function public.mc_teacher_stage(uuid) is
'Derived Mathematics Clinic teacher progression: Stage 1 registered teacher; Stage 2 competition participant; Stage 3 credentials submitted; Stage 4 Director-approved teacher.';
