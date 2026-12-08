create or replace function public.mc_validate_competition_registration()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_tier text; v_required_role text; v_state text; v_account_state text; v_status text; v_actual_role text;
begin
 select c.competition_tier,c.created_for_role,c.state_code into v_tier,v_required_role,v_state
 from public.mc_competitions c where c.id=new.competition_id;
 if v_tier is null then raise exception 'Competition not found'; end if;
 select a.account_role,a.account_status,a.state into v_actual_role,v_status,v_account_state
 from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
 where l.user_id=new.user_id;
 if v_actual_role is null or v_status<>'active' then raise exception 'An active Clinic account is required to enter'; end if;
 if v_required_role='teacher' and v_actual_role<>'teacher' then
   raise exception 'This competition is reserved for approved teachers' using errcode='42501';
 elsif v_required_role='student' and v_actual_role<>'student' then
   raise exception 'This competition is reserved for students' using errcode='42501';
 end if;
 if v_tier='state' and v_state is not null and lower(btrim(coalesce(v_account_state,'')))<>lower(btrim(v_state)) then
   raise exception 'You must be registered in the competition state to enter' using errcode='42501';
 end if;
 return new;
end $$;
drop trigger if exists mc_competition_registration_role_guard on public.mc_competition_entries;
create trigger mc_competition_registration_role_guard before insert on public.mc_competition_entries
for each row execute function public.mc_validate_competition_registration();
