alter table public.mc_multiplication_fact_mastery
  add column if not exists consecutive_incorrect_count integer not null default 0;

create or replace function public.mc_track_multiplication_fact_difficulty()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare
  v_index integer;
  v_prompt text;
  v_parts text[];
  v_fact text;
  v_expected integer;
  v_submitted integer;
  v_base integer;
begin
  if auth.uid() is null or auth.uid() <> new.user_id then
    return new;
  end if;
  if new.submitted_answers is not distinct from old.submitted_answers then
    return new;
  end if;
  v_index := old.question_index;
  if v_index < 0 or v_index >= jsonb_array_length(old.questions) then return new; end if;
  v_prompt := old.questions->v_index->>'prompt';
  v_parts := regexp_match(v_prompt, '([0-9]+)\s*[×x]\s*([0-9]+)');
  if v_parts is null then return new; end if;
  v_fact := least(v_parts[1]::integer,v_parts[2]::integer)::text || 'x' ||
    greatest(v_parts[1]::integer,v_parts[2]::integer)::text;
  v_expected := (old.answers->>v_index)::integer;
  v_submitted := (new.submitted_answers->>v_index)::integer;
  if v_submitted = v_expected then
    update public.mc_multiplication_fact_mastery
      set consecutive_incorrect_count=0, updated_at=clock_timestamp()
      where user_id=new.user_id and academic_level=old.academic_level and fact_key=v_fact;
    return new;
  end if;
  select case old.academic_level
    when 1 then multiplication_level1_seconds
    when 2 then multiplication_level2_seconds
    else multiplication_level3_seconds
  end into v_base
  from public.mc_app_settings where id=true;
  insert into public.mc_multiplication_fact_mastery
    (user_id,academic_level,fact_key,next_limit_seconds,correct_fast_count,consecutive_incorrect_count,updated_at)
  values (new.user_id,old.academic_level,v_fact,coalesce(v_base,7),0,1,clock_timestamp())
  on conflict (user_id,academic_level,fact_key) do update set
    next_limit_seconds = case
      when public.mc_multiplication_fact_mastery.consecutive_incorrect_count >= 1
        then least(coalesce(v_base,7)+2,
                   public.mc_multiplication_fact_mastery.next_limit_seconds+2)
      else public.mc_multiplication_fact_mastery.next_limit_seconds
    end,
    consecutive_incorrect_count = case
      when public.mc_multiplication_fact_mastery.consecutive_incorrect_count >= 1 then 0
      else public.mc_multiplication_fact_mastery.consecutive_incorrect_count+1
    end,
    updated_at=clock_timestamp();
  return new;
end;
$$;
revoke all on function public.mc_track_multiplication_fact_difficulty() from public, anon, authenticated;
drop trigger if exists mc_track_multiplication_fact_difficulty on public.mc_multiplication_sessions;
create trigger mc_track_multiplication_fact_difficulty
after update of submitted_answers on public.mc_multiplication_sessions
for each row execute function public.mc_track_multiplication_fact_difficulty();
