-- Protect private friend rooms from direct Data API reads and uninvited entry inserts.

create or replace function public.mc_can_access_competition(p_competition_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.mc_competitions c
    where c.id = p_competition_id
      and (
        c.competition_scope <> 'private'
        or c.created_by = auth.uid()
        or exists (
          select 1 from public.mc_local_competition_invites i
          where i.competition_id = c.id
            and i.invitee_user_id = auth.uid()
            and i.status in ('pending','accepted')
        )
        or exists (
          select 1 from public.mc_competition_entries e
          where e.competition_id = c.id and e.user_id = auth.uid()
        )
      )
  );
$$;

revoke all on function public.mc_can_access_competition(uuid) from public, anon;
grant execute on function public.mc_can_access_competition(uuid) to authenticated;

drop policy if exists "competition catalog visible to signed-in users" on public.mc_competitions;
create policy "competition catalog visible to signed-in users"
on public.mc_competitions for select to authenticated
using (
  (status <> 'draft' and public.mc_can_access_competition(id))
  or created_by = (select auth.uid())
  or public.mc_current_user_has_role(array['director','admin','lead','manager'])
);

create or replace function public.mc_validate_competition_registration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tier text;
  v_required_role text;
  v_scope text;
  v_state text;
  v_account_state text;
  v_status text;
  v_actual_role text;
  v_teacher_status text;
  v_created_by uuid;
begin
  select c.competition_tier,c.created_for_role,c.competition_scope,c.state_code,c.created_by
  into v_tier,v_required_role,v_scope,v_state,v_created_by
  from public.mc_competitions c where c.id=new.competition_id;
  if v_tier is null then raise exception 'Competition not found'; end if;

  if v_tier='local' and v_scope='private'
     and new.user_id is distinct from v_created_by
     and not exists (
       select 1 from public.mc_local_competition_invites i
       where i.competition_id=new.competition_id
         and i.invitee_user_id=new.user_id
         and i.status='accepted'
     ) then
    raise exception 'A private Local Competition requires an accepted friend invitation' using errcode='42501';
  end if;

  select a.account_role,a.account_status,a.state
  into v_actual_role,v_status,v_account_state
  from public.mc_clinic_identity_links l
  join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
  where l.user_id=new.user_id;
  if v_actual_role is null or v_status<>'active' then
    raise exception 'An active Clinic account is required to enter';
  end if;
  if v_required_role='teacher' and v_actual_role<>'teacher' then
    raise exception 'This competition is reserved for teachers' using errcode='42501';
  elsif v_required_role='student' and v_actual_role<>'student' then
    raise exception 'This competition is reserved for students' using errcode='42501';
  end if;
  if v_tier='teacher' then
    select status into v_teacher_status from public.mc_teacher_profiles where user_id=new.user_id;
    if v_teacher_status is distinct from 'approved' then
      raise exception 'Teacher competition entry requires an approved teacher profile' using errcode='42501';
    end if;
  end if;
  if v_tier='state' or (v_tier='local' and v_scope='state') then
    if v_state is null or lower(btrim(coalesce(v_account_state,'')))<>lower(btrim(v_state)) then
      raise exception 'You must be registered in the competition state or area to enter' using errcode='42501';
    end if;
  end if;
  if v_tier='interstate_pro' and not exists(
    select 1 from public.mc_competition_qualifications q
    where q.user_id=new.user_id and q.qualification_kind='state_top_ten'
      and lower(btrim(coalesce(q.state_code,'')))=lower(btrim(coalesce(v_account_state,'')))
  ) then
    raise exception 'Interstate Pro entry is limited to students who finished in their State top ten' using errcode='42501';
  end if;
  return new;
end;
$$;

revoke all on function public.mc_validate_competition_registration() from public,anon,authenticated;
