-- Server-measured lesson watch time and idempotent hourly coin rewards.
create table if not exists public.mc_lesson_watch_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lesson_video_id uuid not null references public.mc_lesson_videos(id) on delete cascade,
  started_at timestamptz not null default now(),
  last_ping_at timestamptz not null default now(),
  last_player_seconds integer not null default 0 check(last_player_seconds>=0),
  watched_seconds integer not null default 0 check(watched_seconds>=0),
  created_at timestamptz not null default now()
);
create index if not exists mc_lesson_watch_sessions_user_day_idx
on public.mc_lesson_watch_sessions(user_id,started_at desc);
create table if not exists public.mc_lesson_watch_rewards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reward_day date not null,
  hour_number integer not null check(hour_number>0),
  coins_awarded integer not null check(coins_awarded>0),
  created_at timestamptz not null default now(),
  unique(user_id,reward_day,hour_number)
);
alter table public.mc_lesson_watch_sessions enable row level security;
alter table public.mc_lesson_watch_rewards enable row level security;
grant select on public.mc_lesson_watch_sessions,public.mc_lesson_watch_rewards to authenticated;
drop policy if exists "Members read own lesson watch sessions" on public.mc_lesson_watch_sessions;
create policy "Members read own lesson watch sessions" on public.mc_lesson_watch_sessions
for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists "Members read own lesson watch rewards" on public.mc_lesson_watch_rewards;
create policy "Members read own lesson watch rewards" on public.mc_lesson_watch_rewards
for select to authenticated using(user_id=(select auth.uid()));

create or replace function public.mc_start_lesson_watch_session(p_youtube_video_id text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_video uuid; v_role text; v_level integer;
begin
 if v_user is null then raise exception 'Sign in to watch lessons'; end if;
 select a.account_role into v_role from public.mc_clinic_identity_links l
 join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id where l.user_id=v_user and a.account_status='active';
 if v_role is null then raise exception 'An active Clinic account is required'; end if;
 select id into v_video from public.mc_lesson_videos where youtube_video_id=p_youtube_video_id and is_published;
 if v_video is null then raise exception 'This lesson is not published'; end if;
 if not exists(select 1 from public.mc_lesson_video_audiences aud where aud.video_id=v_video and
   ((v_role='student' and aud.association_id in ('student','student-teacher'))
    or (v_role='teacher' and aud.association_id in ('teacher','student-teacher','pta'))
    or (v_role='parent' and aud.association_id in ('parent','pta'))
    or (v_role in ('lead','director','lead_admin') and aud.association_id in ('student','student-teacher','teacher','parent','pta')))) then
   raise exception 'This lesson is not shared with your association';
 end if;
 if v_role='student' then
   select academic_level into v_level from public.user_profiles where user_id=v_user;
   if not exists(select 1 from public.mc_lesson_video_topics vt join public.mc_lesson_topic_levels tl on tl.topic_id=vt.topic_id
     where vt.video_id=v_video and tl.academic_level<=coalesce(v_level,0)) then
     raise exception 'This lesson is outside your academic level';
   end if;
 end if;
 insert into public.mc_lesson_watch_sessions(user_id,lesson_video_id) values(v_user,v_video) returning id into v_video;
 return v_video;
end $$;

create or replace function public.mc_heartbeat_lesson_watch(p_session_id uuid,p_player_seconds integer,p_is_playing boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_session public.mc_lesson_watch_sessions; v_elapsed integer; v_progress integer; v_credit integer;
 v_day date:=(now() at time zone 'Africa/Lagos')::date; v_total integer; v_hours integer; v_hour integer;
 v_rate integer; v_rewards_enabled boolean; v_new integer:=0; v_reward_id uuid;
begin
 if v_user is null then raise exception 'Sign in to record lesson watch time'; end if;
 if p_session_id is null or p_player_seconds is null or p_player_seconds<0 then raise exception 'Invalid lesson watch heartbeat'; end if;
 select * into v_session from public.mc_lesson_watch_sessions where id=p_session_id and user_id=v_user for update;
 if not found then raise exception 'Lesson watch session not found'; end if;
 v_elapsed:=greatest(0,least(75,floor(extract(epoch from (now()-v_session.last_ping_at)))::integer));
 v_progress:=greatest(0,least(75,p_player_seconds-v_session.last_player_seconds+2));
 v_credit:=case when coalesce(p_is_playing,false) then least(v_elapsed,v_progress) else 0 end;
 update public.mc_lesson_watch_sessions set last_ping_at=now(),last_player_seconds=greatest(last_player_seconds,p_player_seconds),
 watched_seconds=watched_seconds+v_credit where id=p_session_id;
 select coalesce(sum(watched_seconds),0)::integer into v_total from public.mc_lesson_watch_sessions
 where user_id=v_user and (started_at at time zone 'Africa/Lagos')::date=v_day;
 v_hours:=floor(v_total/3600.0)::integer;
 select lesson_watch_rewards_enabled,lesson_watch_coins_per_hour into v_rewards_enabled,v_rate
 from public.mc_coin_charge_controls where id=true;
 if coalesce(v_rewards_enabled,false) and coalesce(v_rate,0)>0 and v_hours>0 then
   for v_hour in 1..v_hours loop
     insert into public.mc_lesson_watch_rewards(user_id,reward_day,hour_number,coins_awarded)
     values(v_user,v_day,v_hour,v_rate) on conflict(user_id,reward_day,hour_number) do nothing returning id into v_reward_id;
     if v_reward_id is not null then
       perform public.mc_wallet_post_transaction(v_user,v_rate,'lesson_reward',
         'lesson-watch:'||v_day::text||':'||v_hour::text,v_user,'lesson_watch',v_day::text,
         jsonb_build_object('reward_hour',v_hour,'watched_seconds',v_total));
       v_new:=v_new+v_rate; v_reward_id:=null;
     end if;
   end loop;
 end if;
 return jsonb_build_object('credited_seconds',v_credit,'today_watched_seconds',v_total,'rewarded_coins',v_new);
end $$;
revoke all on function public.mc_start_lesson_watch_session(text) from public,anon;
revoke all on function public.mc_heartbeat_lesson_watch(uuid,integer,boolean) from public,anon;
grant execute on function public.mc_start_lesson_watch_session(text) to authenticated;
grant execute on function public.mc_heartbeat_lesson_watch(uuid,integer,boolean) to authenticated;

create or replace function public.mc_director_update_lesson_watch_rewards(p_actor_user_id uuid,p_enabled boolean,p_coins_per_hour integer)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_actor_user_id is null or p_enabled is null or p_coins_per_hour is null or p_coins_per_hour not between 0 and 10000 then
   raise exception 'Valid Director reward settings are required' using errcode='22023';
 end if;
 if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then
   raise exception 'Global Director permission required' using errcode='42501';
 end if;
 update public.mc_coin_charge_controls set lesson_watch_rewards_enabled=p_enabled,
   lesson_watch_coins_per_hour=p_coins_per_hour,updated_by=p_actor_user_id,updated_at=now() where id=true;
 insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details)
 values(p_actor_user_id,'lesson_watch_rewards_updated','app_setting','lesson_watch_rewards',
   jsonb_build_object('enabled',p_enabled,'coins_per_hour',p_coins_per_hour));
 return (select to_jsonb(c) from public.mc_coin_charge_controls c where id=true);
end $$;
revoke all on function public.mc_director_update_lesson_watch_rewards(uuid,boolean,integer) from public,anon,authenticated;
grant execute on function public.mc_director_update_lesson_watch_rewards(uuid,boolean,integer) to service_role;
