-- Director-editable teacher rank progression rules.
create table if not exists public.mc_teacher_rank_settings (
  singleton boolean primary key default true check(singleton),
  rank2_requires_competition_participation boolean not null default true,
  rank3_requires_credentials_submission boolean not null default true,
  rank4_requires_director_approval boolean not null default true,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.mc_teacher_rank_settings(singleton) values(true) on conflict(singleton) do nothing;
alter table public.mc_teacher_rank_settings enable row level security;
revoke all on public.mc_teacher_rank_settings from anon,authenticated;

create or replace function public.mc_teacher_rank(p_user_id uuid default auth.uid())
returns smallint
language plpgsql stable security definer set search_path=public
as $$
declare
  v_participation_required boolean := true;
  v_credentials_required boolean := true;
  v_approval_required boolean := true;
  v_participated boolean := false;
  v_submitted boolean := false;
  v_approved boolean := false;
begin
  if p_user_id is null or (auth.role() <> 'service_role' and p_user_id <> auth.uid()) then
    raise exception 'You can only check your own teacher rank.' using errcode='42501';
  end if;
  select rank2_requires_competition_participation,rank3_requires_credentials_submission,rank4_requires_director_approval
    into v_participation_required,v_credentials_required,v_approval_required
  from public.mc_teacher_rank_settings where singleton=true;
  select exists(
    select 1 from public.mc_competition_entries e where e.user_id=p_user_id
    union all
    select 1 from public.mc_local_competition_attempts a where a.user_id=p_user_id
  ) into v_participated;
  select exists(select 1 from public.mc_teacher_profiles p where p.user_id=p_user_id and p.application_submitted_at is not null)
    into v_submitted;
  select exists(
    select 1 from public.mc_teacher_profiles p
    join public.mc_clinic_auth_identities i on i.user_id=p.user_id
    join public.mc_clinic_accounts a on a.clinic_id=i.clinic_id
    where p.user_id=p_user_id and a.account_role='teacher' and a.account_status='active' and p.status='approved'
  ) into v_approved;
  if (not v_approval_required or v_approved) then return 4::smallint; end if;
  if (not v_credentials_required or v_submitted) then return 3::smallint; end if;
  if (not v_participation_required or v_participated) then return 2::smallint; end if;
  return 1::smallint;
end;
$$;
revoke all on function public.mc_teacher_rank(uuid) from public,anon;
grant execute on function public.mc_teacher_rank(uuid) to authenticated,service_role;
comment on table public.mc_teacher_rank_settings is
'Global Director-configurable rules for teacher ranks. Parents and students never receive ranks.';
-- Keep the legacy RPC name compatible while applying the Director-configured Rank rules.
create or replace function public.mc_teacher_stage(p_user_id uuid default auth.uid())
returns smallint
language sql stable security definer set search_path=public
as $$
  select public.mc_teacher_rank(p_user_id);
$$;
revoke all on function public.mc_teacher_stage(uuid) from public,anon;
grant execute on function public.mc_teacher_stage(uuid) to authenticated,service_role;
comment on function public.mc_teacher_stage(uuid) is
'Compatibility alias for the Director-configurable teacher rank. The user-facing term is Rank, not Stage.';


insert into public.mc_motivational_messages
  (message,message_type,audience_roles,academic_levels,display_seconds,schedule_mode,active,priority)
select
  'Do you know that Mathematics Clinic holds teacher competitions on Sundays? Compete with fellow teachers, test your skills and grow your rank.',
  'motivation',array['teacher']::text[],array[1,2,3]::smallint[],10,'anytime',true,25
where not exists (
  select 1 from public.mc_motivational_messages
  where message='Do you know that Mathematics Clinic holds teacher competitions on Sundays? Compete with fellow teachers, test your skills and grow your rank.'
    and audience_roles=array['teacher']::text[]
);
