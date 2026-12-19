alter table public.mc_counseling_requests add column if not exists requester_read_at timestamptz,add column if not exists staff_read_at timestamptz,add column if not exists staff_response_at timestamptz;
update public.mc_counseling_requests set staff_response_at=updated_at where staff_response is not null and staff_response_at is null;
create or replace function public.mc_stamp_care_staff_response()
returns trigger language plpgsql set search_path=''
as $$
begin
 if new.staff_response is distinct from old.staff_response and new.staff_response is not null then new.staff_response_at:=now();end if;
 return new;
end $$;
drop trigger if exists mc_counseling_staff_response_timestamp on public.mc_counseling_requests;
create trigger mc_counseling_staff_response_timestamp before update of staff_response on public.mc_counseling_requests for each row execute function public.mc_stamp_care_staff_response();
create or replace function public.mc_mark_care_messages_read()
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null then raise exception 'Sign in required';end if;
 if public.mc_management_role_for_user(v_user) is not null then update public.mc_counseling_requests set staff_read_at=now() where staff_response is null;
 else update public.mc_counseling_requests set requester_read_at=now() where user_id=v_user;end if;
 return true;
end $$;
revoke all on function public.mc_mark_care_messages_read() from public,anon;
grant execute on function public.mc_mark_care_messages_read() to authenticated;
create or replace function public.mc_list_unread_care_messages()
returns integer language plpgsql stable security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_count integer;
begin
 if v_user is null then return 0;end if;
 if public.mc_management_role_for_user(v_user) is not null then select count(*)::integer into v_count from public.mc_counseling_requests where staff_response is null and coalesce(staff_read_at,'epoch'::timestamptz)<created_at;
 else select count(*)::integer into v_count from public.mc_counseling_requests where user_id=v_user and staff_response is not null and coalesce(requester_read_at,'epoch'::timestamptz)<coalesce(staff_response_at,updated_at);end if;
 return coalesce(v_count,0);
end $$;
revoke all on function public.mc_list_unread_care_messages() from public,anon;
grant execute on function public.mc_list_unread_care_messages() to authenticated;