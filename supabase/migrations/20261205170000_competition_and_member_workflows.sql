-- Competition lifecycle, practice controls, teacher finance, messaging, notification,
-- invitation, leaderboard and account-governance foundations.
create table if not exists public.mc_competitions (
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(btrim(title)) between 1 and 200),
 competition_tier text not null check(competition_tier in ('state','interstate_pro','national')),
 state_code text,
 status text not null default 'draft' check(status in ('draft','scheduled','active','paused','completed','cancelled')),
 timezone text not null default 'Africa/Lagos',
 scheduled_start timestamptz,
 current_stage smallint not null default 1 check(current_stage between 1 and 10),
 settings jsonb not null default '{}'::jsonb check(jsonb_typeof(settings)='object'),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.mc_competition_stages (
 id uuid primary key default gen_random_uuid(),
 competition_id uuid not null references public.mc_competitions(id) on delete cascade,
 stage_number smallint not null check(stage_number between 1 and 10),
 title text not null,
 status text not null default 'pending' check(status in ('pending','scheduled','active','paused','completed','cancelled')),
 scheduled_start timestamptz,
 duration_minutes integer not null default 60 check(duration_minutes between 1 and 1440),
 qualification_percent numeric(5,2) check(qualification_percent between 0 and 100),
 qualification_limit integer check(qualification_limit > 0),
 scoring_rules jsonb not null default '{}'::jsonb check(jsonb_typeof(scoring_rules)='object'),
 started_at timestamptz,
 completed_at timestamptz,
 created_at timestamptz not null default now(),
 unique(competition_id,stage_number)
);
create table if not exists public.mc_competition_entries (
 id uuid primary key default gen_random_uuid(),
 competition_id uuid not null references public.mc_competitions(id) on delete cascade,
 stage_id uuid not null references public.mc_competition_stages(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete restrict,
 entry_status text not null default 'registered' check(entry_status in ('registered','eligible','disqualified','qualified','eliminated')),
 entry_coins integer not null default 0 check(entry_coins >= 0),
 score numeric(12,3) not null default 0,
 rank integer,
 qualified_at timestamptz,
 created_at timestamptz not null default now(),
 unique(stage_id,user_id)
);
create table if not exists public.mc_competition_scores (
 id uuid primary key default gen_random_uuid(),
 entry_id uuid not null references public.mc_competition_entries(id) on delete cascade,
 judge_user_id uuid not null references auth.users(id) on delete restrict,
 criterion text not null check(length(btrim(criterion)) between 1 and 100),
 score numeric(8,3) not null check(score >= 0),
 maximum_score numeric(8,3) not null check(maximum_score > 0 and score <= maximum_score),
 comments text not null default '' check(length(comments) <= 2000),
 created_at timestamptz not null default now(),
 unique(entry_id,judge_user_id,criterion)
);
create table if not exists public.mc_competition_events (
 id uuid primary key default gen_random_uuid(),
 competition_id uuid not null references public.mc_competitions(id) on delete cascade,
 stage_id uuid references public.mc_competition_stages(id) on delete cascade,
 actor_user_id uuid references auth.users(id) on delete set null,
 event_type text not null,
 reason text not null default '',
 payload jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create table if not exists public.mc_practice_settings (
 id boolean primary key default true check(id),
 enabled boolean not null default true,
 coin_cost integer not null default 4 check(coin_cost >= 0),
 question_count integer not null default 10 check(question_count between 1 and 100),
 daily_limit integer check(daily_limit is null or daily_limit > 0),
 updated_by uuid references auth.users(id),
 updated_at timestamptz not null default now()
);
insert into public.mc_practice_settings(id) values(true) on conflict(id) do nothing;

create table if not exists public.mc_teacher_profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null,
 qualification text not null default '',
 subjects text[] not null default '{}',
 biography text not null default '',
 tax_percent numeric(5,2) not null default 10 check(tax_percent between 0 and 100),
 payout_account_name text,
 payout_bank_code text,
 payout_account_number_encrypted text,
 status text not null default 'pending' check(status in ('pending','approved','suspended','rejected')),
 approved_by uuid references auth.users(id),
 approved_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.mc_finance_ledger (
 id uuid primary key default gen_random_uuid(),
 owner_user_id uuid references auth.users(id) on delete restrict,
 actor_user_id uuid references auth.users(id) on delete set null,
 entry_type text not null check(entry_type in ('credit','debit','tax','commission','payout','refund','adjustment')),
 category text not null,
 amount_minor bigint not null check(amount_minor > 0),
 currency char(3) not null default 'NGN',
 reference text not null unique,
 related_user_id uuid references auth.users(id) on delete set null,
 metadata jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index if not exists mc_finance_ledger_owner_created_idx on public.mc_finance_ledger(owner_user_id,created_at desc);
create table if not exists public.mc_notifications (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 category text not null,
 title text not null check(length(btrim(title)) between 1 and 200),
 body text not null default '',
 payload jsonb not null default '{}'::jsonb,
 scheduled_for timestamptz not null default now(),
 sent_at timestamptz,
 read_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists mc_notifications_due_idx on public.mc_notifications(scheduled_for) where sent_at is null;
create index if not exists mc_notifications_user_idx on public.mc_notifications(user_id,created_at desc);
create table if not exists public.mc_conversations (
 id uuid primary key default gen_random_uuid(),
 conversation_type text not null default 'direct' check(conversation_type in ('direct','group','support','class')),
 title text not null default '',
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now()
);
create table if not exists public.mc_conversation_members (
 conversation_id uuid not null references public.mc_conversations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 member_role text not null default 'member' check(member_role in ('owner','teacher','parent','student','member')),
 joined_at timestamptz not null default now(),
 muted_until timestamptz,
 primary key(conversation_id,user_id)
);
create table if not exists public.mc_invites (
 id uuid primary key default gen_random_uuid(),
 inviter_user_id uuid not null references auth.users(id) on delete cascade,
 invite_code text not null unique,
 invited_email text,
 invited_phone text,
 reward_coins integer not null default 0 check(reward_coins >= 0),
 status text not null default 'pending' check(status in ('pending','accepted','expired','revoked')),
 accepted_by uuid references auth.users(id),
 accepted_at timestamptz,
 expires_at timestamptz,
 created_at timestamptz not null default now(),
 check(invited_email is not null or invited_phone is not null)
);
create table if not exists public.mc_account_suspensions (
 user_id uuid primary key references auth.users(id) on delete cascade,
 status text not null default 'suspended' check(status in ('suspended','active')),
 reason text not null check(length(btrim(reason)) between 1 and 2000),
 suspended_by uuid not null references auth.users(id),
 suspended_at timestamptz not null default now(),
 expires_at timestamptz,
 restored_by uuid references auth.users(id),
 restored_at timestamptz
);
create table if not exists public.mc_leaderboard_snapshots (
 id uuid primary key default gen_random_uuid(),
 board_key text not null,
 period_key text not null,
 user_id uuid not null references auth.users(id) on delete cascade,
 score numeric(14,3) not null default 0,
 rank integer not null check(rank > 0),
 metrics jsonb not null default '{}'::jsonb,
 generated_at timestamptz not null default now(),
 unique(board_key,period_key,user_id)
);

alter table public.mc_competitions enable row level security;
alter table public.mc_competition_stages enable row level security;
alter table public.mc_competition_entries enable row level security;
alter table public.mc_competition_scores enable row level security;
alter table public.mc_competition_events enable row level security;
alter table public.mc_practice_settings enable row level security;
alter table public.mc_teacher_profiles enable row level security;
alter table public.mc_finance_ledger enable row level security;
alter table public.mc_notifications enable row level security;
alter table public.mc_conversations enable row level security;
alter table public.mc_conversation_members enable row level security;
alter table public.mc_invites enable row level security;
alter table public.mc_account_suspensions enable row level security;
alter table public.mc_leaderboard_snapshots enable row level security;

create policy "competition catalog visible to signed-in users" on public.mc_competitions for select to authenticated using(status <> 'draft' or created_by=auth.uid() or public.mc_current_user_has_role(array['director','admin','lead','manager']));
create policy "competition managers create competitions" on public.mc_competitions for insert to authenticated with check(created_by=auth.uid() and public.mc_current_user_has_role(array['director','admin','lead','manager']));
create policy "competition managers update competitions" on public.mc_competitions for update to authenticated using(public.mc_current_user_has_role(array['director','admin','lead','manager'])) with check(public.mc_current_user_has_role(array['director','admin','lead','manager']));
create policy "stages visible with competition" on public.mc_competition_stages for select to authenticated using(exists(select 1 from public.mc_competitions c where c.id=competition_id and (c.status <> 'draft' or c.created_by=auth.uid() or public.mc_current_user_has_role(array['director','admin','lead','manager']))));
create policy "competition managers manage stages" on public.mc_competition_stages for all to authenticated using(public.mc_current_user_has_role(array['director','admin','lead','manager'])) with check(public.mc_current_user_has_role(array['director','admin','lead','manager']));
create policy "entries visible to owner and competition staff" on public.mc_competition_entries for select to authenticated using(user_id=auth.uid() or public.mc_current_user_has_role(array['director','admin','lead','manager','teacher']));
create policy "users register themselves" on public.mc_competition_entries for insert to authenticated with check(user_id=auth.uid());
create policy "competition staff manage entries" on public.mc_competition_entries for update to authenticated using(public.mc_current_user_has_role(array['director','admin','lead','manager'])) with check(public.mc_current_user_has_role(array['director','admin','lead','manager']));
create policy "scores visible to entry owner and staff" on public.mc_competition_scores for select to authenticated using(exists(select 1 from public.mc_competition_entries e where e.id=entry_id and e.user_id=auth.uid()) or public.mc_current_user_has_role(array['director','admin','lead','manager','teacher']));
create policy "judges submit own scores" on public.mc_competition_scores for insert to authenticated with check(judge_user_id=auth.uid() and public.mc_current_user_has_role(array['director','admin','lead','manager','teacher']));
create policy "competition events staff only" on public.mc_competition_events for select to authenticated using(public.mc_current_user_has_role(array['director','admin','lead','manager']));
create policy "competition events append by staff" on public.mc_competition_events for insert to authenticated with check(actor_user_id=auth.uid() and public.mc_current_user_has_role(array['director','admin','lead','manager']));
create policy "practice settings readable" on public.mc_practice_settings for select to authenticated using(true);
create policy "practice settings managed by staff" on public.mc_practice_settings for update to authenticated using(public.mc_current_user_has_role(array['director','admin','lead','manager'])) with check(public.mc_current_user_has_role(array['director','admin','lead','manager']));
create policy "teacher profile owner and staff" on public.mc_teacher_profiles for select to authenticated using(user_id=auth.uid() or public.mc_current_user_has_role(array['director','admin','lead','manager']));
create policy "teachers create own profile" on public.mc_teacher_profiles for insert to authenticated with check(user_id=auth.uid());
create policy "teacher profile updates owner and staff" on public.mc_teacher_profiles for update to authenticated using(user_id=auth.uid() or public.mc_current_user_has_role(array['director','admin','lead','manager'])) with check(user_id=auth.uid() or public.mc_current_user_has_role(array['director','admin','lead','manager']));
create policy "ledger owner and finance staff" on public.mc_finance_ledger for select to authenticated using(owner_user_id=auth.uid() or public.mc_current_user_has_role(array['director','admin','finance']));
create policy "users read own notifications" on public.mc_notifications for select to authenticated using(user_id=auth.uid());
create policy "users mark own notifications read" on public.mc_notifications for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "conversation member reads conversation" on public.mc_conversations for select to authenticated using(exists(select 1 from public.mc_conversation_members m where m.conversation_id=id and m.user_id=auth.uid()));
create policy "conversation creator inserts" on public.mc_conversations for insert to authenticated with check(created_by=auth.uid());
create policy "members list own memberships" on public.mc_conversation_members for select to authenticated using(user_id=auth.uid());
create policy "inviter sees own invites" on public.mc_invites for select to authenticated using(inviter_user_id=auth.uid());
create policy "members create own invites" on public.mc_invites for insert to authenticated with check(inviter_user_id=auth.uid());
create policy "account suspension visible to owner and staff" on public.mc_account_suspensions for select to authenticated using(user_id=auth.uid() or public.mc_current_user_has_role(array['director','admin']));
create policy "leaderboards visible to members" on public.mc_leaderboard_snapshots for select to authenticated using(true);

-- Server-only write surface for immutable financial postings and governance.
revoke all on public.mc_finance_ledger from public, anon, authenticated;
grant select on public.mc_finance_ledger to authenticated;
revoke insert, update, delete on public.mc_finance_ledger from authenticated;
revoke all on public.mc_account_suspensions from public, anon, authenticated;
grant select on public.mc_account_suspensions to authenticated;
revoke insert, update, delete on public.mc_account_suspensions from authenticated;
