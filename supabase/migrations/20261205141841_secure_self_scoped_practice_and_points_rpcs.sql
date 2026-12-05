create or replace function public.mc_submit_my_practice_answer(p_attempt_id uuid,p_question_id uuid,p_choice text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 return public.mc_submit_practice_answer(p_attempt_id,auth.uid(),p_question_id,p_choice);
end;
$$;
revoke all on function public.mc_submit_my_practice_answer(uuid,uuid,text) from public,anon;
grant execute on function public.mc_submit_my_practice_answer(uuid,uuid,text) to authenticated;
revoke all on function public.mc_submit_practice_answer(uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.mc_submit_practice_answer(uuid,uuid,uuid,text,boolean) from public,anon,authenticated;

create or replace function public.mc_redeem_my_points(p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 return public.mc_points_redeem_for_coins(auth.uid(),p_idempotency_key,'points_conversion',null);
end;
$$;
revoke all on function public.mc_redeem_my_points(text) from public,anon;
grant execute on function public.mc_redeem_my_points(text) to authenticated;
revoke all on function public.mc_points_redeem_for_coins(uuid,text,text,text) from public,anon,authenticated;
