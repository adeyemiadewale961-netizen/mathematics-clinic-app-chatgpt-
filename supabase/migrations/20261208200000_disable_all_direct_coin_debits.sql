-- Extend the central charging switch to older workflows that performed wallet updates directly.
do $$
declare v_def text;
begin
  -- Solution access becomes free while charges are disabled; the access grant is still recorded.
  v_def:=pg_get_functiondef('public.mc_purchase_solution_access(uuid,uuid,text,text,uuid)'::regprocedure);
  if position('lesson_watch_rewards' in v_def)=0 then
    v_def:=replace(v_def,
      '  -- A previous purchase of this exact solution grants access without a second charge.',
      '  if not coalesce((select charges_enabled from public.mc_coin_charge_controls where id=true),false) then v_cost:=0; end if;'||E'\n\n'||'  -- A previous purchase of this exact solution grants access without a second charge.');
    execute v_def;
  end if;

  -- Paid advert placement is treated as an ordinary request while coin charges are off.
  v_def:=pg_get_functiondef('public.mc_request_advert(text,text,integer,smallint,text,boolean,text)'::regprocedure);
  if position('v_charges_enabled boolean' in v_def)=0 then
    v_def:=replace(v_def,
      ' v_existing public.mc_coin_ledger%rowtype;'||E'\n'||'begin',
      ' v_existing public.mc_coin_ledger%rowtype;'||E'\n'||' v_charges_enabled boolean;'||E'\n'||'begin'||E'\n'||' select charges_enabled into v_charges_enabled from public.mc_coin_charge_controls where id=true;'||E'\n'||' if not coalesce(v_charges_enabled,false) then v_cost:=0; end if;');
    execute v_def;
  end if;

  -- Video upload requests: preserve the request but do not deduct the 10-coin fee.
  v_def:=pg_get_functiondef('public.mc_request_video_clip_upload(uuid,text,text)'::regprocedure);
  if position('v_charges_enabled boolean' in v_def)=0 then
    v_def:=replace(v_def,
      'v_existing public.mc_coin_ledger%rowtype;'||E'\n'||'begin',
      'v_existing public.mc_coin_ledger%rowtype; v_cost integer:=10; v_charges_enabled boolean;'||E'\n'||'begin'||E'\n'||' select charges_enabled into v_charges_enabled from public.mc_coin_charge_controls where id=true;'||E'\n'||' if not coalesce(v_charges_enabled,false) then v_cost:=0; end if;');
    v_def:=replace(v_def,'if not found or v_wallet.balance<10 then raise exception',
      'if v_cost>0 and (not found or v_wallet.balance<v_cost) then raise exception');
    v_def:=replace(v_def,
      ' insert into public.mc_coin_ledger(user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)'||E'\n'||
      ' values(v_user,v_user,-10,v_wallet.balance-10,''video_upload_voice_request'',p_idempotency_key,''video_clip'',p_clip_id::text,''{}''::jsonb);'||E'\n'||
      ' update public.mc_coin_wallets set balance=balance-10,updated_at=now() where user_id=v_user;'||E'\n'||
      ' return jsonb_build_object(''ok'',true,''duplicate'',false,''balance'',v_wallet.balance-10);',
      ' if v_cost>0 then'||E'\n'||
      '  insert into public.mc_coin_ledger(user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)'||E'\n'||
      '  values(v_user,v_user,-v_cost,v_wallet.balance-v_cost,''video_upload_voice_request'',p_idempotency_key,''video_clip'',p_clip_id::text,''{}''::jsonb);'||E'\n'||
      '  update public.mc_coin_wallets set balance=balance-v_cost,updated_at=now() where user_id=v_user;'||E'\n'||
      ' end if;'||E'\n'||
      ' return jsonb_build_object(''ok'',true,''duplicate'',false,''balance'',coalesce(v_wallet.balance,0)-v_cost,''charged'',v_cost>0);');
    execute v_def;
  end if;

  -- Voting remains available to authorised voters but costs zero while charges are off.
  v_def:=pg_get_functiondef('public.mc_vote_video_clip(uuid,text)'::regprocedure);
  if position('v_charges_enabled boolean' in v_def)=0 then
    v_def:=replace(v_def,
      ' v_existing public.mc_coin_ledger%rowtype;'||E'\n'||'begin',
      ' v_existing public.mc_coin_ledger%rowtype; v_cost integer:=10; v_charges_enabled boolean;'||E'\n'||'begin'||E'\n'||' select charges_enabled into v_charges_enabled from public.mc_coin_charge_controls where id=true;'||E'\n'||' if not coalesce(v_charges_enabled,false) then v_cost:=0; end if;');
    v_def:=replace(v_def,
      ' select * into v_wallet from public.mc_coin_wallets where user_id=v_user for update;'||E'\n'||
      ' if not found or v_wallet.balance<10 then raise exception ''Not enough coins to vote'' using errcode=''22023''; end if;'||E'\n'||
      ' insert into public.mc_video_clip_votes(clip_id,user_id) values(p_clip_id,v_user);'||E'\n'||
      ' insert into public.mc_coin_ledger(user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)'||E'\n'||
      ' values(v_user,v_user,-10,v_wallet.balance-10,''video_vote'',p_idempotency_key,''video_clip'',p_clip_id::text,''{}''::jsonb);'||E'\n'||
      ' update public.mc_coin_wallets set balance=balance-10,updated_at=now() where user_id=v_user;'||E'\n'||
      ' return jsonb_build_object(''ok'',true,''duplicate'',false,''balance'',v_wallet.balance-10);',
      ' if v_cost>0 then'||E'\n'||
      '  select * into v_wallet from public.mc_coin_wallets where user_id=v_user for update;'||E'\n'||
      '  if not found or v_wallet.balance<v_cost then raise exception ''Not enough coins to vote'' using errcode=''22023''; end if;'||E'\n'||
      ' else'||E'\n'||
      '  select * into v_wallet from public.mc_coin_wallets where user_id=v_user;'||E'\n'||
      ' end if;'||E'\n'||
      ' insert into public.mc_video_clip_votes(clip_id,user_id) values(p_clip_id,v_user);'||E'\n'||
      ' if v_cost>0 then'||E'\n'||
      '  insert into public.mc_coin_ledger(user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)'||E'\n'||
      '  values(v_user,v_user,-v_cost,v_wallet.balance-v_cost,''video_vote'',p_idempotency_key,''video_clip'',p_clip_id::text,''{}''::jsonb);'||E'\n'||
      '  update public.mc_coin_wallets set balance=balance-v_cost,updated_at=now() where user_id=v_user;'||E'\n'||
      ' end if;'||E'\n'||
      ' return jsonb_build_object(''ok'',true,''duplicate'',false,''balance'',coalesce(v_wallet.balance,0)-v_cost,''charged'',v_cost>0);');
    execute v_def;
  end if;
end $$;
