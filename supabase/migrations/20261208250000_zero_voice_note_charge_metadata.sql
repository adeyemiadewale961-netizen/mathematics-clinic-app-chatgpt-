do $$
declare v_def text;
begin
 v_def:=pg_get_functiondef('public.mc_send_association_message(text,text,text,integer,text)'::regprocedure);
 v_def:=replace(v_def,
   '    v_fee := greatest(1,ceil(p_voice_seconds * 10.0 / 60.0)::integer);',
   '    v_fee := greatest(1,ceil(p_voice_seconds * 10.0 / 60.0)::integer);'||E'\n'||
   '    if not coalesce((select charges_enabled from public.mc_coin_charge_controls where id=true),false) then v_fee:=0; end if;');
 execute v_def;
end $$;
