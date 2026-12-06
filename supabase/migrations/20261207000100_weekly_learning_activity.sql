create table if not exists public.mc_learning_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_type text not null check (activity_type in (
    'practice_questions',
    'multiplication_table',
    'competition_attempt',
    'lesson_watched',
    'new_lesson_viewed'
  )),
  quantity integer not null default 1 check (quantity > 0),
  source_id text not null,
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint mc_learning_activity_once unique (user_id, activity_type, source_id)
);

create index if not exists mc_learning_activity_user_time_idx
  on public.mc_learning_activity (user_id, occurred_at desc);

alter table public.mc_learning_activity enable row level security;

drop policy if exists "Learners can read their own learning activity" on public.mc_learning_activity;
create policy "Learners can read their own learning activity"
  on public.mc_learning_activity for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Learners can record their own learning activity" on public.mc_learning_activity;
create policy "Learners can record their own learning activity"
  on public.mc_learning_activity for insert to authenticated
  with check ((select auth.uid()) = user_id);

grant select, insert on public.mc_learning_activity to authenticated;
revoke update, delete on public.mc_learning_activity from anon, authenticated;

create or replace function public.mc_record_my_learning_activity(
  p_activity_type text,
  p_source_id text,
  p_quantity integer default 1,
  p_metadata jsonb default '{}'::jsonb
) returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to record learning activity';
  end if;
  if p_activity_type not in ('multiplication_table', 'lesson_watched', 'new_lesson_viewed') then
    raise exception 'Unsupported activity type';
  end if;
  if p_source_id is null or length(trim(p_source_id)) = 0 or length(p_source_id) > 200 then
    raise exception 'A valid activity reference is required';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 1000 then
    raise exception 'Invalid activity quantity';
  end if;
  insert into public.mc_learning_activity(user_id, activity_type, source_id, quantity, metadata)
  values (auth.uid(), p_activity_type, trim(p_source_id), p_quantity, coalesce(p_metadata, '{}'::jsonb))
  on conflict (user_id, activity_type, source_id) do nothing;
  return found;
end;
$$;

revoke all on function public.mc_record_my_learning_activity(text, text, integer, jsonb) from public, anon;
grant execute on function public.mc_record_my_learning_activity(text, text, integer, jsonb) to authenticated;

create or replace function public.mc_track_completed_practice_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'completed' and new.completed_at is not null and cardinality(new.question_ids) > 0 then
    insert into public.mc_learning_activity(user_id, activity_type, source_id, quantity, occurred_at, metadata)
    values (
      new.user_id,
      'practice_questions',
      new.id::text,
      cardinality(new.question_ids),
      new.completed_at,
      jsonb_build_object('score', new.score)
    )
    on conflict (user_id, activity_type, source_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists mc_track_completed_practice_activity on public.mc_practice_attempts;
create trigger mc_track_completed_practice_activity
  after insert or update of status, completed_at on public.mc_practice_attempts
  for each row execute function public.mc_track_completed_practice_activity();

create or replace function public.mc_track_scored_competition_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
begin
  select user_id into v_user_id
  from public.mc_competition_entries
  where id = new.entry_id;
  if v_user_id is not null then
    insert into public.mc_learning_activity(user_id, activity_type, source_id, quantity, occurred_at, metadata)
    values (v_user_id, 'competition_attempt', new.entry_id::text, 1, new.created_at,
      jsonb_build_object('criterion', new.criterion))
    on conflict (user_id, activity_type, source_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists mc_track_scored_competition_activity on public.mc_competition_scores;
create trigger mc_track_scored_competition_activity
  after insert on public.mc_competition_scores
  for each row execute function public.mc_track_scored_competition_activity();
