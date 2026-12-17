-- Ensure each remote TTT edit can generate a distinct student notification, even when edits happen within the same second.
create or replace function public.mc_ttt_upsert_child_slot(p_child_user_id uuid,p_day smallint,p_hour smallint,p_activity text,p_subject text,p_color text,p_notes text,p_enabled boolean default true,p_timezone text default 'Africa/Lagos')
returns public.mc_ttt_slots language plpgsql security definer set search_path=''
as $fn$
declare v_row public.mc_ttt_slots;
begin
 if not public.mc_ttt_can_manage_student(p_child_user_id) then
  raise exception 'This student is not linked to your parent or approved teacher account' using errcode='42501';
 end if;
 if p_day<0 or p_day>6 or p_hour<0 or p_hour>23 or char_length(btrim(coalesce(p_activity,'')))<1 then
  raise exception 'Choose a valid day, hour and task' using errcode='22023';
 end if;
 insert into public.mc_ttt_slots(user_id,day_of_week,hour_of_day,activity,subject,color,notes,enabled,timezone,updated_at)
 values(p_child_user_id,p_day,p_hour,btrim(p_activity),nullif(btrim(coalesce(p_subject,'')),''),coalesce(p_color,'#2563eb'),coalesce(p_notes,''),coalesce(p_enabled,true),coalesce(nullif(p_timezone,''),'Africa/Lagos'),now())
 on conflict(user_id,day_of_week,hour_of_day) do update set activity=excluded.activity,subject=excluded.subject,color=excluded.color,notes=excluded.notes,enabled=excluded.enabled,timezone=excluded.timezone,completed_at=null,updated_at=now()
 returning * into v_row;
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
 values(p_child_user_id,'ttt','TTT timetable updated','Your parent or teacher updated your Time, Task and Target timetable. Open TTT to refresh your reminders.',jsonb_build_object('type','ttt_schedule_updated','day',p_day,'hour',p_hour),now(),'ttt-updated:'||p_child_user_id::text||':'||p_day::text||':'||p_hour::text||':'||to_char(clock_timestamp(),'YYYYMMDDHH24MISSUS'));
 return v_row;
end;
$fn$;
