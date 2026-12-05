alter table public.mc_video_clips add column if not exists upload_request_note text;
alter table public.mc_video_clips add column if not exists upload_requested_at timestamptz;
create or replace function public.mc_vote_video_clip(p_clip_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid:=auth.uid(); v_wallet public.mc_coin_wallets%rowtype; v_clip public.mc_video_clips%rowtype; v_existing public.mc_coin_ledger%rowtype;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if length(btrim(coalesce(p_idempotency_key,''))) not between 8 and 200 then raise exception 'Invalid payment reference' using errcode='22023'; end if;
 if not exists(select 1 from public.user_roles r where r.user_id=v_user and lower(r.role) in ('teacher','lead','director','admin')) then raise exception 'Teachers and authorised staff vote on videos' using errcode='42501'; end if;
 select * into v_clip from public.mc_video_clips where id=p_clip_id and status in ('approved','uploaded') for update;
 if not found then raise exception 'This clip is not open for voting' using errcode='22023'; end if;
 if exists(select 1 from public.mc_video_clip_votes where clip_id=p_clip_id and user_id=v_user) then
  select * into v_wallet from public.mc_coin_wallets where user_id=v_user;
  return jsonb_build_object('ok',true,'duplicate',true,'balance',coalesce(v_wallet.balance,0));
 end if;
 select * into v_existing from public.mc_coin_ledger where user_id=v_user and idempotency_key=p_idempotency_key;
 if v_existing.id is not null then raise exception 'Payment reference already used' using errcode='23505'; end if;
 select * into v_wallet from public.mc_coin_wallets where user_id=v_user for update;
 if not found or v_wallet.balance<10 then raise exception 'Not enough coins to vote' using errcode='22023'; end if;
 insert into public.mc_video_clip_votes(clip_id,user_id) values(p_clip_id,v_user);
 insert into public.mc_coin_ledger(user_id,actor_user_id,coin_delta,balance_after,event_type,idempotency_key,source_type,source_id,metadata)
 values(v_user,v_user,-10,v_wallet.balance-10,'video_vote',p_idempotency_key,'video_clip',p_clip_id::text,'{}'::jsonb);
 update public.mc_coin_wallets set balance=balance-10,updated_at=now() where user_id=v_user;
 return jsonb_build_object('ok',true,'duplicate',false,'balance',v_wallet.balance-10);
end; $$;
revoke all on function public.mc_vote_video_clip(uuid,text) from public,anon;
grant execute on function public.mc_vote_video_clip(uuid,text) to authenticated;
create or replace function public.mc_request_video_clip_upload(p_clip_id uuid,p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid:=auth.uid(); v_clip public.mc_video_clips%rowtype;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 update public.mc_video_clips set upload_request_note=left(btrim(coalesce(p_note,'')),1000),upload_requested_at=now()
 where id=p_clip_id and owner_user_id=v_user and status='approved' returning * into v_clip;
 if not found then raise exception 'Only the owner of an approved clip can request upload' using errcode='42501'; end if;
 return jsonb_build_object('ok',true,'requested_at',v_clip.upload_requested_at);
end; $$;
revoke all on function public.mc_request_video_clip_upload(uuid,text) from public,anon;
grant execute on function public.mc_request_video_clip_upload(uuid,text) to authenticated;
