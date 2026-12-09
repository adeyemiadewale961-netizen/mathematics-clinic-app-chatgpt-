-- Director-managed feature tier catalogue. This config does not enable subscription sales;
-- Play Billing and entitlement enforcement must be integrated before any Pro gate is activated.
create table if not exists public.mc_feature_plan_settings (
  feature_key text primary key check (feature_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  display_name text not null,
  category text not null,
  access_tier text not null default 'free' check (access_tier in ('free','pro')),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.mc_feature_plan_settings enable row level security;
revoke all on public.mc_feature_plan_settings from public, anon, authenticated;

insert into public.mc_feature_plan_settings(feature_key,display_name,category,access_tier) values
 ('lessons','Video lessons','Learning','free'),
 ('practice','Practice questions','Learning','free'),
 ('question_bank','Question Bank','Learning','free'),
 ('assignments','Assignments','Learning','free'),
 ('competitions','Competitions','Competition','free'),
 ('multiplication_table','Multiplication-table practice','Learning','free'),
 ('parent_dashboard','Parent dashboard','Family','free'),
 ('teacher_tools','Teacher tools','Teaching','free'),
 ('chat','Chat and associations','Communication','free'),
 ('live_classes','Live classes and meetings','Communication','free'),
 ('progress_analytics','Progress analytics','Reports','free'),
 ('video_solutions','Video solutions','Learning','free'),
 ('voice_notes','Voice notes','Communication','free'),
 ('adverts','Adverts and promotions','Media','free'),
 ('story_studio','Story Studio','Media','free')
on conflict(feature_key) do nothing;

create table if not exists public.mc_subscription_plan_settings (
  id boolean primary key default true check (id),
  monthly_price_kobo integer check (monthly_price_kobo is null or monthly_price_kobo between 100 and 100000000),
  currency text not null default 'NGN' check (currency='NGN'),
  subscriptions_enabled boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.mc_subscription_plan_settings enable row level security;
revoke all on public.mc_subscription_plan_settings from public, anon, authenticated;
insert into public.mc_subscription_plan_settings(id,subscriptions_enabled) values(true,false)
on conflict(id) do nothing;

create or replace function public.mc_director_set_feature_tier(
  p_actor_user_id uuid,p_feature_key text,p_access_tier text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_row public.mc_feature_plan_settings;
begin
 if p_actor_user_id is null or p_feature_key is null or p_access_tier not in ('free','pro') then
  raise exception 'Director, feature and valid tier are required' using errcode='22023';
 end if;
 if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then
  raise exception 'Global Director permission required' using errcode='42501';
 end if;
 update public.mc_feature_plan_settings set access_tier=p_access_tier,updated_by=p_actor_user_id,updated_at=now()
 where feature_key=p_feature_key returning * into v_row;
 if not found then raise exception 'Unknown feature key' using errcode='22023'; end if;
 insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details)
 values(p_actor_user_id,'feature_access_tier_updated','feature_plan',p_feature_key,
 jsonb_build_object('access_tier',p_access_tier));
 return to_jsonb(v_row);
end; $$;
revoke all on function public.mc_director_set_feature_tier(uuid,text,text) from public,anon,authenticated;
grant execute on function public.mc_director_set_feature_tier(uuid,text,text) to service_role;

create or replace function public.mc_director_set_subscription_price(
 p_actor_user_id uuid,p_monthly_price_kobo integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_row public.mc_subscription_plan_settings;
begin
 if p_actor_user_id is null or (p_monthly_price_kobo is not null and p_monthly_price_kobo not between 100 and 100000000) then
  raise exception 'Director and valid monthly price are required' using errcode='22023';
 end if;
 if not exists(select 1 from public.user_roles where user_id=p_actor_user_id and role='director' and branch_id is null) then
  raise exception 'Global Director permission required' using errcode='42501';
 end if;
 update public.mc_subscription_plan_settings set monthly_price_kobo=p_monthly_price_kobo,
 updated_by=p_actor_user_id,updated_at=now() where id=true returning * into v_row;
 insert into public.mc_director_audit_log(actor_user_id,action,target_type,target_id,details)
 values(p_actor_user_id,'subscription_price_drafted','subscription_plan','global',
 jsonb_build_object('monthly_price_kobo',p_monthly_price_kobo,'subscriptions_enabled',false));
 return to_jsonb(v_row);
end; $$;
revoke all on function public.mc_director_set_subscription_price(uuid,integer) from public,anon,authenticated;
grant execute on function public.mc_director_set_subscription_price(uuid,integer) to service_role;
