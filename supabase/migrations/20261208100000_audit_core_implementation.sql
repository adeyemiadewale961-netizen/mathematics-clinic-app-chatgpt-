-- Mathematics Clinic audit implementation: authoritative lesson, teacher, competition and coin controls.
-- Existing balances and configured fee amounts are deliberately preserved.

-- 1) Global coin charging switch. Rewards remain independently configurable.
create table if not exists public.mc_coin_charge_controls (
  id boolean primary key default true check (id),
  charges_enabled boolean not null default false,
  lesson_watch_rewards_enabled boolean not null default true,
  lesson_watch_coins_per_hour integer not null default 0 check (lesson_watch_coins_per_hour >= 0 and lesson_watch_coins_per_hour <= 10000),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.mc_coin_charge_controls(id,charges_enabled,lesson_watch_rewards_enabled,lesson_watch_coins_per_hour)
values(true,false,true,0) on conflict(id) do nothing;
alter table public.mc_coin_charge_controls enable row level security;
drop policy if exists "Director reads coin charge controls" on public.mc_coin_charge_controls;
create policy "Director reads coin charge controls" on public.mc_coin_charge_controls
for select to authenticated using (public.mc_is_global_director());

-- Preserve the original transaction engine, placing a central switch in front of all debits.
do $$
begin
  if to_regprocedure('public._mc_wallet_post_transaction_apply(uuid,integer,text,text,uuid,text,text,jsonb)') is null
     and to_regprocedure('public.mc_wallet_post_transaction(uuid,integer,text,text,uuid,text,text,jsonb)') is not null then
    alter function public.mc_wallet_post_transaction(uuid,integer,text,text,uuid,text,text,jsonb)
      rename to _mc_wallet_post_transaction_apply;
  end if;
end $$;
create or replace function public.mc_wallet_post_transaction(
  p_user_id uuid,p_coin_delta integer,p_event_type text,p_idempotency_key text,
  p_actor_user_id uuid default null,p_source_type text default null,p_source_id text default null,
  p_metadata jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_enabled boolean; v_balance integer;
begin
  if p_coin_delta < 0 then
    select charges_enabled into v_enabled from public.mc_coin_charge_controls where id=true;
    if coalesce(v_enabled,false)=false then
      select balance into v_balance from public.mc_coin_wallets where user_id=p_user_id;
      return jsonb_build_object('ok',true,'duplicate',false,'charged',false,'balance',coalesce(v_balance,0),
        'reason','coin_charging_temporarily_disabled');
    end if;
  end if;
  return public._mc_wallet_post_transaction_apply(
    p_user_id,p_coin_delta,p_event_type,p_idempotency_key,p_actor_user_id,p_source_type,p_source_id,p_metadata
  );
end $$;
revoke all on function public.mc_wallet_post_transaction(uuid,integer,text,text,uuid,text,text,jsonb) from public,anon,authenticated;
revoke all on function public._mc_wallet_post_transaction_apply(uuid,integer,text,text,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.mc_wallet_post_transaction(uuid,integer,text,text,uuid,text,text,jsonb) to service_role;
grant execute on function public._mc_wallet_post_transaction_apply(uuid,integer,text,text,uuid,text,text,jsonb) to service_role;

create or replace function public.mc_director_set_coin_charging(p_actor_user_id uuid,p_enabled boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if p_actor_user_id is null or p_enabled is null then raise exception 'Director and charging state are required'; end if;
  if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then
    raise exception 'Global Director permission required' using errcode='42501';
  end if;
  update public.mc_coin_charge_controls set charges_enabled=p_enabled,updated_by=p_actor_user_id,updated_at=now() where id=true;
  insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details)
  values(p_actor_user_id,'coin_charging_toggled','app_setting','coin_charging',jsonb_build_object('enabled',p_enabled));
  return (select to_jsonb(c) from public.mc_coin_charge_controls c where id=true);
end $$;
revoke all on function public.mc_director_set_coin_charging(uuid,boolean) from public,anon,authenticated;
grant execute on function public.mc_director_set_coin_charging(uuid,boolean) to service_role;

-- 2) Director-managed curriculum: a topic may belong to several academic levels,
-- and one YouTube video may be shared with several topics and member associations.
create table if not exists public.mc_lesson_topics (
  id uuid primary key default gen_random_uuid(),
  title text not null check(length(btrim(title)) between 1 and 180),
  description text not null default '',
  parent_topic_id uuid references public.mc_lesson_topics(id) on delete set null,
  sort_order integer not null default 0,
  is_published boolean not null default false,
  created_by uuid not null references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.mc_lesson_topic_levels (
  topic_id uuid not null references public.mc_lesson_topics(id) on delete cascade,
  academic_level smallint not null check(academic_level between 1 and 3),
  primary key(topic_id,academic_level)
);
create table if not exists public.mc_lesson_videos (
  id uuid primary key default gen_random_uuid(),
  youtube_video_id text not null unique check(length(btrim(youtube_video_id)) between 6 and 32),
  title text not null check(length(btrim(title)) between 1 and 240),
  description text not null default '',
  duration_seconds integer check(duration_seconds is null or duration_seconds between 1 and 86400),
  thumbnail_url text,
  is_published boolean not null default false,
  created_by uuid not null references auth.users(id),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.mc_lesson_video_topics (
  video_id uuid not null references public.mc_lesson_videos(id) on delete cascade,
  topic_id uuid not null references public.mc_lesson_topics(id) on delete cascade,
  primary key(video_id,topic_id)
);
create table if not exists public.mc_lesson_video_audiences (
  video_id uuid not null references public.mc_lesson_videos(id) on delete cascade,
  association_id text not null check(association_id in ('student','student-teacher','teacher','parent','pta')),
  primary key(video_id,association_id)
);
alter table public.mc_lesson_topics enable row level security;
alter table public.mc_lesson_topic_levels enable row level security;
alter table public.mc_lesson_videos enable row level security;
alter table public.mc_lesson_video_topics enable row level security;
alter table public.mc_lesson_video_audiences enable row level security;
grant select,insert,update,delete on public.mc_lesson_topics,public.mc_lesson_topic_levels,public.mc_lesson_videos,public.mc_lesson_video_topics,public.mc_lesson_video_audiences to authenticated;
drop policy if exists "Published lesson topics are readable" on public.mc_lesson_topics;
create policy "Published lesson topics are readable" on public.mc_lesson_topics for select to authenticated
using(is_published or public.mc_is_global_director());
drop policy if exists "Director manages lesson topics" on public.mc_lesson_topics;
create policy "Director manages lesson topics" on public.mc_lesson_topics for all to authenticated
using(public.mc_is_global_director()) with check(public.mc_is_global_director());
drop policy if exists "Published topic levels are readable" on public.mc_lesson_topic_levels;
create policy "Published topic levels are readable" on public.mc_lesson_topic_levels for select to authenticated
using(exists(select 1 from public.mc_lesson_topics t where t.id=topic_id and (t.is_published or public.mc_is_global_director())));
drop policy if exists "Director manages topic levels" on public.mc_lesson_topic_levels;
create policy "Director manages topic levels" on public.mc_lesson_topic_levels for all to authenticated
using(public.mc_is_global_director()) with check(public.mc_is_global_director());
drop policy if exists "Published lesson videos are readable" on public.mc_lesson_videos;
create policy "Published lesson videos are readable" on public.mc_lesson_videos for select to authenticated
using(is_published or public.mc_is_global_director());
drop policy if exists "Director manages lesson videos" on public.mc_lesson_videos;
create policy "Director manages lesson videos" on public.mc_lesson_videos for all to authenticated
using(public.mc_is_global_director()) with check(public.mc_is_global_director());
drop policy if exists "Published video topic links are readable" on public.mc_lesson_video_topics;
create policy "Published video topic links are readable" on public.mc_lesson_video_topics for select to authenticated
using(exists(select 1 from public.mc_lesson_videos v where v.id=video_id and (v.is_published or public.mc_is_global_director())));
drop policy if exists "Director manages video topic links" on public.mc_lesson_video_topics;
create policy "Director manages video topic links" on public.mc_lesson_video_topics for all to authenticated
using(public.mc_is_global_director()) with check(public.mc_is_global_director());
drop policy if exists "Published video audiences are readable" on public.mc_lesson_video_audiences;
create policy "Published video audiences are readable" on public.mc_lesson_video_audiences for select to authenticated
using(exists(select 1 from public.mc_lesson_videos v where v.id=video_id and (v.is_published or public.mc_is_global_director())));
drop policy if exists "Director manages video audiences" on public.mc_lesson_video_audiences;
create policy "Director manages video audiences" on public.mc_lesson_video_audiences for all to authenticated
using(public.mc_is_global_director()) with check(public.mc_is_global_director());

-- 3) Teacher application evidence and a flexible, auditable checklist.
alter table public.mc_teacher_profiles
  add column if not exists application_checklist jsonb not null default '{}'::jsonb,
  add column if not exists cv_document_path text,
  add column if not exists supporting_document_paths text[] not null default '{}',
  add column if not exists application_submitted_at timestamptz;
create table if not exists public.mc_teacher_application_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_type text not null check(document_type in ('cv','qualification','identity','reference','sample_lesson','other')),
  storage_path text not null unique,
  original_filename text not null,
  review_status text not null default 'pending' check(review_status in ('pending','accepted','rejected')),
  review_note text not null default '',
  uploaded_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz
);
alter table public.mc_teacher_application_documents enable row level security;
grant select,insert,update,delete on public.mc_teacher_application_documents to authenticated;
drop policy if exists "Teachers read own application documents" on public.mc_teacher_application_documents;
create policy "Teachers read own application documents" on public.mc_teacher_application_documents for select to authenticated
using(user_id=(select auth.uid()) or public.mc_is_global_director());
drop policy if exists "Teachers submit own application documents" on public.mc_teacher_application_documents;
create policy "Teachers submit own application documents" on public.mc_teacher_application_documents for insert to authenticated
with check(user_id=(select auth.uid()) and exists(select 1 from public.mc_teacher_profiles p where p.user_id=(select auth.uid())));
drop policy if exists "Director reviews application documents" on public.mc_teacher_application_documents;
create policy "Director reviews application documents" on public.mc_teacher_application_documents for update to authenticated
using(public.mc_is_global_director()) with check(public.mc_is_global_director());
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('mc-teacher-applications','mc-teacher-applications',false,10485760,
 array['application/pdf','image/jpeg','image/png','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict(id) do update set public=false,file_size_limit=10485760,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "Teachers upload own application files" on storage.objects;
create policy "Teachers upload own application files" on storage.objects for insert to authenticated
with check(bucket_id='mc-teacher-applications' and (storage.foldername(name))[1]=(select auth.uid())::text
 and exists(select 1 from public.mc_teacher_profiles p where p.user_id=(select auth.uid())));
drop policy if exists "Teachers and Director read application files" on storage.objects;
create policy "Teachers and Director read application files" on storage.objects for select to authenticated
using(bucket_id='mc-teacher-applications' and ((storage.foldername(name))[1]=(select auth.uid())::text or public.mc_is_global_director()));

-- 4) Extend the server competition catalog to support separately administered local and teacher tracks.
alter table public.mc_competitions drop constraint if exists mc_competitions_competition_tier_check;
alter table public.mc_competitions add constraint mc_competitions_competition_tier_check
check(competition_tier in ('state','interstate_pro','national','local','teacher'));
alter table public.mc_competitions add column if not exists competition_scope text not null default 'public'
check(competition_scope in ('public','private','branch','state'));
alter table public.mc_competitions add column if not exists host_branch_id uuid references public.mc_branches(id);
alter table public.mc_competitions add column if not exists created_for_role text not null default 'student'
check(created_for_role in ('student','teacher','all'));
create table if not exists public.mc_competition_qualifications (
  id uuid primary key default gen_random_uuid(),
  source_competition_id uuid not null references public.mc_competitions(id) on delete cascade,
  source_stage_id uuid not null references public.mc_competition_stages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  qualification_kind text not null check(qualification_kind in ('state_top_ten','interstate_top_three','national_top_three','stage_progression','manual')),
  state_code text,
  rank integer not null check(rank>0),
  created_at timestamptz not null default now(),
  unique(source_competition_id,source_stage_id,user_id,qualification_kind)
);
alter table public.mc_competition_qualifications enable row level security;
grant select on public.mc_competition_qualifications to authenticated;
drop policy if exists "Members read own competition qualifications" on public.mc_competition_qualifications;
create policy "Members read own competition qualifications" on public.mc_competition_qualifications for select to authenticated
using(user_id=(select auth.uid()) or public.mc_is_global_director());

create or replace function public.mc_finalize_competition_stage()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_tier text; v_original integer; v_total integer; v_keep integer; v_next uuid; v_state text;
begin
 if new.status<>'completed' or old.status='completed' then return new; end if;
 select c.competition_tier,c.state_code into v_tier,v_state from public.mc_competitions c where c.id=new.competition_id;
 select count(*) into v_total from public.mc_competition_entries e where e.stage_id=new.id and e.entry_status<>'disqualified';
 if v_total=0 then return new; end if;
 if v_tier='state' and new.stage_number=3 then
   select count(*) into v_original from public.mc_competition_entries e
   join public.mc_competition_stages s on s.id=e.stage_id
   where s.competition_id=new.competition_id and s.stage_number=1 and e.entry_status<>'disqualified';
   v_keep:=greatest(1,ceil(coalesce(v_original,v_total)*0.30)::integer);
 elsif new.qualification_limit is not null then
   v_keep:=least(v_total,new.qualification_limit);
 elsif new.qualification_percent is not null then
   v_keep:=greatest(1,ceil(v_total*new.qualification_percent/100.0)::integer);
 elsif v_tier='state' and new.stage_number=1 then
   v_keep:=greatest(1,ceil(v_total*0.50)::integer);
 elsif v_tier in ('interstate_pro','national') and not exists(select 1 from public.mc_competition_stages s where s.competition_id=new.competition_id and s.stage_number>new.stage_number) then
   v_keep:=least(v_total,3);
 else
   v_keep:=v_total;
 end if;
 with ranked as (
   select e.id,row_number() over(order by coalesce((select sum(s.score) from public.mc_competition_scores s where s.entry_id=e.id),e.score) desc,e.created_at asc,e.id asc)::integer as pos
   from public.mc_competition_entries e where e.stage_id=new.id and e.entry_status<>'disqualified'
 )
 update public.mc_competition_entries e set rank=r.pos,
   entry_status=case when r.pos<=v_keep then 'qualified' else 'eliminated' end,
   qualified_at=case when r.pos<=v_keep then coalesce(e.qualified_at,now()) else null end
 from ranked r where e.id=r.id;
 select id into v_next from public.mc_competition_stages
 where competition_id=new.competition_id and stage_number=new.stage_number+1;
 if v_next is not null then
   insert into public.mc_competition_entries(competition_id,stage_id,user_id,entry_status,entry_coins,score)
   select e.competition_id,v_next,e.user_id,'eligible',0,e.score
   from public.mc_competition_entries e
   where e.stage_id=new.id and e.entry_status='qualified'
   on conflict(stage_id,user_id) do update set entry_status='eligible';
   insert into public.mc_competition_qualifications(source_competition_id,source_stage_id,user_id,qualification_kind,state_code,rank)
   select new.competition_id,new.id,e.user_id,'stage_progression',v_state,e.rank
   from public.mc_competition_entries e where e.stage_id=new.id and e.entry_status='qualified'
   on conflict do nothing;
 else
   insert into public.mc_competition_qualifications(source_competition_id,source_stage_id,user_id,qualification_kind,state_code,rank)
   select new.competition_id,new.id,e.user_id,
     case when v_tier='state' then 'state_top_ten'
          when v_tier='interstate_pro' then 'interstate_top_three'
          when v_tier='national' then 'national_top_three'
          else 'manual' end,
     v_state,e.rank
   from public.mc_competition_entries e
   where e.stage_id=new.id and e.rank<=case when v_tier='state' then 10 else 3 end
   on conflict do nothing;
 end if;
 insert into public.mc_competition_events(competition_id,stage_id,event_type,payload)
 values(new.competition_id,new.id,'stage_qualification_finalized',
   jsonb_build_object('qualified_count',v_keep,'participant_count',v_total,'stage_number',new.stage_number))
 on conflict do nothing;
 return new;
end $$;
drop trigger if exists mc_finalize_competition_stage on public.mc_competition_stages;
create trigger mc_finalize_competition_stage after update of status on public.mc_competition_stages
for each row execute function public.mc_finalize_competition_stage();

-- 5) Enforce the Student–Teacher question-only rule at the database boundary,
-- including attempts to bypass the normal message RPC.
create or replace function public.mc_enforce_student_teacher_question_only()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_association text; v_role text;
begin
 select c.association_id into v_association from public.mc_conversations c where c.id::text=new.room_id;
 if v_association='student-teacher' then
   select a.account_role into v_role
   from public.mc_clinic_identity_links l join public.mc_clinic_accounts a on a.clinic_id=l.clinic_id
   where l.user_id=new.sender_user_id;
   if v_role='student' then
     if new.voice_path is not null or length(btrim(coalesce(new.body,'')))=0
       or position('?' in new.body)=0 then
       raise exception 'Students may only post written questions in the Student–Teacher Association. Include a question mark.' using errcode='42501';
     end if;
   end if;
 end if;
 return new;
end $$;
drop trigger if exists mc_student_teacher_question_only on public.mc_messages;
create trigger mc_student_teacher_question_only before insert on public.mc_messages
for each row execute function public.mc_enforce_student_teacher_question_only();

-- Existing user balances are untouched. The charging switch is OFF by default;
-- lesson reward controls remain ON and can be configured independently.
