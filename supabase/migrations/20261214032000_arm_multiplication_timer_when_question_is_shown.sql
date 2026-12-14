alter table public.mc_multiplication_sessions
  add column if not exists question_timer_armed boolean not null default false;

create or replace function public.mc_get_multiplication_question_time_limit(p_session_id uuid)
returns integer
language plpgsql security definer set search_path='' as $$
declare
  v_session public.mc_multiplication_sessions%rowtype;
  v_settings record;
  v_base integer;
  v_prompt text;
  v_parts text[];
  v_fact text;
  v_limit integer;
begin
  if auth.uid() is null then raise exception 'Sign in to continue'; end if;
  select * into v_session from public.mc_multiplication_sessions
    where id=p_session_id and user_id=auth.uid() and status='started' for update;
  if not found then raise exception 'Multiplication session is not active'; end if;
  if not v_session.question_timer_armed then
    update public.mc_multiplication_sessions
      set question_started_at=clock_timestamp(), question_timer_armed=true
      where id=v_session.id;
  end if;
  select * into v_settings from public.mc_app_settings where id=true;
  v_base:=case v_session.academic_level
    when 1 then v_settings.multiplication_level1_seconds
    when 2 then v_settings.multiplication_level2_seconds
    else v_settings.multiplication_level3_seconds end;
  v_prompt:=v_session.questions->v_session.question_index->>'prompt';
  v_parts:=regexp_match(v_prompt,'([0-9]+)\s*[×x]\s*([0-9]+)');
  if v_parts is null then return v_base; end if;
  v_fact:=least(v_parts[1]::integer,v_parts[2]::integer)::text||'x'||
    greatest(v_parts[1]::integer,v_parts[2]::integer)::text;
  select m.next_limit_seconds into v_limit
  from public.mc_multiplication_fact_mastery m
  where m.user_id=auth.uid() and m.academic_level=v_session.academic_level and m.fact_key=v_fact;
  return coalesce(v_limit,v_base);
end;
$$;
revoke all on function public.mc_get_multiplication_question_time_limit(uuid) from public, anon;
grant execute on function public.mc_get_multiplication_question_time_limit(uuid) to authenticated;

create or replace function public.mc_advance_multiplication_session(p_session_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_session public.mc_multiplication_sessions%rowtype;
begin
  if v_user is null then raise exception 'Sign in to continue'; end if;
  select * into v_session from public.mc_multiplication_sessions
    where id=p_session_id and user_id=v_user for update;
  if not found or v_session.status<>'started' or not v_session.awaiting_next then return false; end if;
  update public.mc_multiplication_sessions set awaiting_next=false,
    question_started_at=clock_timestamp(),question_timer_armed=false
    where id=p_session_id;
  return true;
end;
$$;
revoke all on function public.mc_advance_multiplication_session(uuid) from public, anon;
grant execute on function public.mc_advance_multiplication_session(uuid) to authenticated;
