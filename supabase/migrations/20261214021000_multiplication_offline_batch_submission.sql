create or replace function public.mc_submit_multiplication_session_batch(p_session_id uuid,p_answers jsonb,p_total_elapsed_ms integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_user uuid:=auth.uid(); v_session public.mc_multiplication_sessions%rowtype; v_settings record;
 v_i integer; v_total integer; v_prompt text; v_parts text[]; v_expected integer; v_answer integer;
 v_elapsed integer; v_limit integer; v_correct integer:=0; v_time_up integer:=0; v_wrong integer:=0;
 v_status text; v_submitted jsonb:='[]'::jsonb; v_now timestamptz:=clock_timestamp();
begin
 if v_user is null then raise exception 'Sign in to submit this multiplication session'; end if;
 if jsonb_typeof(p_answers)<>'array' or p_total_elapsed_ms is null or p_total_elapsed_ms<0 or p_total_elapsed_ms>3600000 then raise exception 'Invalid multiplication session submission'; end if;
 select * into v_session from public.mc_multiplication_sessions where id=p_session_id and user_id=v_user for update;
 if not found then raise exception 'Multiplication session not found'; end if;
 if v_session.status='completed' then return jsonb_build_object('accepted',true,'duplicate',true,'correct_count',v_session.correct_count,'total',jsonb_array_length(v_session.questions),'total_elapsed_ms',v_session.total_elapsed_ms); end if;
 if v_session.status not in ('started','missed') then raise exception 'This session cannot be submitted'; end if;
 if v_session.started_at>=v_session.expires_at then raise exception 'Invalid session start time'; end if;
 if v_session.activity_type='progressive' and v_now>v_session.expires_at then raise exception 'This progressive session has expired'; end if;
 v_total:=jsonb_array_length(v_session.questions);
 if jsonb_array_length(p_answers)<>v_total then raise exception 'Submit every question in the set'; end if;
 select * into v_settings from public.mc_app_settings where id=true;
 for v_i in 0..v_total-1 loop
  if jsonb_typeof(p_answers->v_i)<>'object' then raise exception 'Invalid answer record'; end if;
  v_answer:=(p_answers->v_i->>'answer')::integer; v_elapsed:=(p_answers->v_i->>'elapsed_ms')::integer;
  if v_answer < -1 or v_answer>144 or v_elapsed<0 or v_elapsed>3600000 then raise exception 'Invalid answer record'; end if;
  v_limit:=case v_session.academic_level when 1 then v_settings.multiplication_level1_seconds when 2 then v_settings.multiplication_level2_seconds else v_settings.multiplication_level3_seconds end;
  v_prompt:=v_session.questions->v_i->>'prompt'; v_parts:=regexp_match(v_prompt,'([0-9]+)\\s*[×x]\\s*([0-9]+)');
  if v_parts is null then raise exception 'Invalid stored question'; end if;
  v_expected:=v_parts[1]::integer*v_parts[2]::integer;
  if v_elapsed>v_limit*1000 or v_answer=-1 then v_status:='time_up'; v_time_up:=v_time_up+1;
  elsif v_answer=v_expected then v_status:='correct'; v_correct:=v_correct+1;
  else v_status:='wrong'; v_wrong:=v_wrong+1; end if;
  v_submitted:=v_submitted||jsonb_build_array(jsonb_build_object('answer',v_answer,'elapsed_ms',v_elapsed,'status',v_status));
 end loop;
 update public.mc_multiplication_sessions set submitted_answers=v_submitted,question_index=v_total,correct_count=v_correct,awaiting_next=false,total_elapsed_ms=p_total_elapsed_ms,status='completed',completed_at=v_now where id=v_session.id;
 insert into public.mc_learning_activity(user_id,activity_type,source_id,quantity,occurred_at,metadata)
 values(v_user,'multiplication_table',v_session.id::text,v_total,v_now,jsonb_build_object('mode',v_session.activity_type,'table_number',v_session.table_number,'correct',v_correct,'wrong',v_wrong,'time_up',v_time_up,'total',v_total,'elapsed_ms',p_total_elapsed_ms))
 on conflict(user_id,activity_type,source_id) do nothing;
 return jsonb_build_object('accepted',true,'duplicate',false,'correct_count',v_correct,'wrong_count',v_wrong,'time_up_count',v_time_up,'total',v_total,'total_elapsed_ms',p_total_elapsed_ms,'completed_at',v_now);
end; $$;
revoke all on function public.mc_submit_multiplication_session_batch(uuid,jsonb,integer) from public;
grant execute on function public.mc_submit_multiplication_session_batch(uuid,jsonb,integer) to authenticated;