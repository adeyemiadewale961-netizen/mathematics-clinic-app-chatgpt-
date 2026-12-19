create table if not exists public.mc_competition_preparation_responses(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 competition_id uuid not null references public.mc_competitions(id) on delete cascade,
 stage_id uuid references public.mc_competition_stages(id) on delete cascade,
 reminder_date date not null,
 response text not null check(response in ('yes','no')),
 responded_at timestamptz not null default now(),
 unique(user_id,competition_id,stage_id,reminder_date)
);
create unique index if not exists mc_competition_preparation_response_unique
on public.mc_competition_preparation_responses(user_id,competition_id,coalesce(stage_id,'00000000-0000-0000-0000-000000000000'::uuid),reminder_date);
alter table public.mc_competition_preparation_responses enable row level security;
revoke all on public.mc_competition_preparation_responses from public,anon,authenticated;
grant select on public.mc_competition_preparation_responses to authenticated;
drop policy if exists "Learners read own competition preparation responses" on public.mc_competition_preparation_responses;
create policy "Learners read own competition preparation responses" on public.mc_competition_preparation_responses for select to authenticated using(user_id=(select auth.uid()));
create or replace function public.mc_competition_respond_preparation(p_competition_id uuid,p_stage_id uuid,p_reminder_date date,p_response text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();
begin
 if v_user is null then raise exception 'Sign in required'; end if;
 if p_response not in ('yes','no') then raise exception 'Choose Yes or No'; end if;
 if not exists(select 1 from public.mc_competition_entries e where e.user_id=v_user and e.competition_id=p_competition_id and (p_stage_id is null or e.stage_id=p_stage_id) and e.entry_status not in ('withdrawn','disqualified','completed')) then raise exception 'You are not registered for this competition stage.'; end if;
 insert into public.mc_competition_preparation_responses(user_id,competition_id,stage_id,reminder_date,response) values(v_user,p_competition_id,p_stage_id,p_reminder_date,p_response);
 return jsonb_build_object('ok',true,'response',p_response);
exception when unique_violation then raise exception 'You have already answered this competition preparation reminder.';
end $$;
revoke all on function public.mc_competition_respond_preparation(uuid,uuid,date,text) from public,anon;
grant execute on function public.mc_competition_respond_preparation(uuid,uuid,date,text) to authenticated;
create or replace function public.mc_enqueue_competition_preparation_reminders()
returns integer language plpgsql security definer set search_path=''
as $$
declare v_count integer;
begin
 with scheduled as (
  select e.user_id,c.id as competition_id,st.id as stage_id,c.title,c.competition_tier,coalesce(st.title,c.title) as stage_title,
   coalesce(st.scheduled_start,c.scheduled_start) as starts_at,coalesce(nullif(c.timezone,''),'Africa/Lagos') as tz,
   coalesce(nullif(c.settings->>'preparation_topic',''),nullif(c.settings->>'topic',''),nullif(c.settings->'preparation'->>'topic','')) as topic,
   (now() at time zone coalesce(nullif(c.timezone,''),'Africa/Lagos')) as local_now,
   (coalesce(st.scheduled_start,c.scheduled_start) at time zone coalesce(nullif(c.timezone,''),'Africa/Lagos')) as local_start
  from public.mc_competitions c join public.mc_competition_entries e on e.competition_id=c.id
  left join public.mc_competition_stages st on st.id=e.stage_id
  where c.competition_tier in ('state','interstate','national') and c.status in ('scheduled','active')
   and coalesce(st.scheduled_start,c.scheduled_start) is not null and e.entry_status not in ('withdrawn','disqualified','completed')
 ), due as (
  select *,greatest(0,ceil(extract(epoch from (local_start-local_now))/60)::integer) as minutes_remaining,
   case
    when extract(dow from local_now)=3 and extract(dow from local_start)=6 and local_start::date-local_now::date=3 then 'topic'
    when extract(dow from local_now)=4 and extract(dow from local_start)=6 and local_start::date-local_now::date=2 then 'practice'
    when extract(dow from local_now)=5 and extract(dow from local_start)=6 and local_start::date-local_now::date=1 and extract(minute from local_now)=0 and mod(extract(hour from local_now)::integer,3)=0 then 'friday'
    when extract(dow from local_now)=6 and local_start::date=local_now::date and local_start>local_now and mod(floor(extract(epoch from (local_start-local_now))/60)::integer,38)=0 then 'saturday'
    else null end as cadence
  from scheduled
 ), ready as (
  select *,case cadence when 'topic' then 'Wednesday topic reminder' when 'practice' then 'Thursday practice reminder' when 'friday' then 'Friday competition preparation reminder' when 'saturday' then 'Saturday competition countdown' end as reminder_title,
   case cadence
    when 'topic' then 'Have you started preparing for your Saturday '||initcap(competition_tier)||' competition? Preparation topic: '||coalesce(topic,'Check your published competition preparation topic')||'.'
    when 'practice' then 'Have you practised for your Saturday '||initcap(competition_tier)||' competition? Topic: '||coalesce(topic,'Check your published competition preparation topic')||'.'
    when 'friday' then 'Have you started preparing for your Saturday '||initcap(competition_tier)||' competition? It begins in about '||minutes_remaining||' minutes.'
    when 'saturday' then 'Your Saturday '||initcap(competition_tier)||' competition begins in about '||minutes_remaining||' minutes. Have you practised?'
   end as reminder_body,
   case cadence when 'topic' then 'wed' when 'practice' then 'thu'
    when 'friday' then 'fri-'||floor(extract(hour from local_now)/3)::integer::text
    when 'saturday' then 'sat-'||floor(minutes_remaining::numeric/38)::integer::text end as bucket
  from due where cadence is not null and minutes_remaining>0
 )
 insert into public.mc_notifications(user_id,category,title,body,payload,scheduled_for,idempotency_key)
 select user_id,'competition',reminder_title,reminder_body,
  jsonb_build_object('type','competition_preparation','competition_id',competition_id,'stage_id',stage_id,'competition_tier',competition_tier,'starts_at',starts_at,'minutes_remaining',minutes_remaining,'preparation_topic',topic,'read_aloud',true,'requires_response',true),
  now(),'competition-preparation:'||user_id::text||':'||competition_id::text||':'||coalesce(stage_id::text,'main')||':'||local_now::date::text||':'||bucket
 from ready on conflict(idempotency_key) where idempotency_key is not null do nothing;
 get diagnostics v_count=row_count; return v_count;
end $$;
revoke all on function public.mc_enqueue_competition_preparation_reminders() from public,anon,authenticated;
grant execute on function public.mc_enqueue_competition_preparation_reminders() to service_role;
do $$ begin
 if exists(select 1 from cron.job where jobname='mc-competition-preparation-reminders') then perform cron.unschedule('mc-competition-preparation-reminders'); end if;
 perform cron.schedule('mc-competition-preparation-reminders','* * * * *','select public.mc_enqueue_competition_preparation_reminders();');
end $$;