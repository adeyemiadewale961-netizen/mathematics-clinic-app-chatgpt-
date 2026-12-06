
create or replace function public.mc_send_association_message(p_association_id text,p_body text default '',p_voice_path text default null,p_voice_seconds integer default null,p_idempotency_key text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_conversation uuid; v_fee integer:=0; v_message public.mc_messages%rowtype; v_wallet jsonb; v_key text;
begin
 if v_user is null then raise exception 'Sign in to send a message'; end if;
 v_conversation:=public.mc_open_association_conversation(p_association_id);
 if length(trim(coalesce(p_body,'')))=0 and p_voice_path is null then raise exception 'Write a message or record a voice note'; end if;
 if p_voice_path is not null then
  if p_voice_seconds is null or p_voice_seconds<1 or p_voice_seconds>60 then raise exception 'Voice notes can be up to one minute'; end if;
  if split_part(p_voice_path,'/',1)<>v_conversation::text or split_part(p_voice_path,'/',2)<>v_user::text then raise exception 'Invalid voice note'; end if;
  v_fee:=greatest(1,ceil(p_voice_seconds*10.0/60.0)::integer);
 end if;
 v_key:=coalesce(nullif(trim(p_idempotency_key),''),'association-message:'||gen_random_uuid()::text);
 if length(v_key)<8 or length(v_key)>200 then raise exception 'Invalid message reference'; end if;
 select * into v_message from public.mc_messages where sender_user_id=v_user and idempotency_key=v_key;
 if found then return jsonb_build_object('id',v_message.id,'duplicate',true); end if;
 if v_fee>0 then v_wallet:=public.mc_wallet_post_transaction(v_user,-v_fee,'chat_voice_message','chat-voice:'||v_key,v_user,'association_chat',v_conversation::text,jsonb_build_object('voice_seconds',p_voice_seconds,'rate_per_minute',10)); end if;
 insert into public.mc_messages(room_id,sender_user_id,body,voice_path,voice_seconds,voice_coins,idempotency_key)
 values(v_conversation::text,v_user,coalesce(p_body,''),p_voice_path,p_voice_seconds,v_fee,v_key) returning * into v_message;
 return jsonb_build_object('id',v_message.id,'duplicate',false,'voice_coins',v_fee,'wallet_balance',case when v_wallet is null then null else v_wallet->'balance' end);
end;
$$;
revoke all on function public.mc_send_association_message(text,text,text,integer,text) from public,anon;
grant execute on function public.mc_send_association_message(text,text,text,integer,text) to authenticated;
