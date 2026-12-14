create table if not exists public.mc_holiday_settings (
  id boolean primary key default true check (id),
  holiday_start_date date,
  holiday_end_date date,
  piano_stage_links jsonb not null default '{"stage1":"","stage2":"","stage3":"","stage4":""}'::jsonb,
  chess_daily_limit integer not null default 5 check (chess_daily_limit between 0 and 100),
  scrabble_daily_limit integer not null default 5 check (scrabble_daily_limit between 0 and 100),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

insert into public.mc_holiday_settings (id) values (true) on conflict (id) do nothing;
alter table public.mc_holiday_settings enable row level security;
revoke all on public.mc_holiday_settings from anon, authenticated;

create or replace function public.mc_director_get_holiday_settings()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_result jsonb;
begin
  if not public.mc_is_global_director() then raise exception 'Only the global Director can view Holiday settings.'; end if;
  select jsonb_build_object(
    'holiday_start_date', holiday_start_date,
    'holiday_end_date', holiday_end_date,
    'piano_stage_links', piano_stage_links,
    'chess_daily_limit', chess_daily_limit,
    'scrabble_daily_limit', scrabble_daily_limit,
    'updated_at', updated_at
  ) into v_result from public.mc_holiday_settings where id = true;
  return coalesce(v_result, '{}'::jsonb);
end;
$$;

create or replace function public.mc_director_update_holiday_settings(
  p_holiday_start_date date,
  p_holiday_end_date date,
  p_piano_stage_links jsonb,
  p_chess_daily_limit integer,
  p_scrabble_daily_limit integer
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_links jsonb; v_key text; v_url text;
begin
  if not public.mc_is_global_director() then raise exception 'Only the global Director can change Holiday settings.'; end if;
  if p_holiday_start_date is not null and p_holiday_end_date is not null and p_holiday_end_date < p_holiday_start_date then
    raise exception 'Holiday end date cannot be before the start date.';
  end if;
  if p_chess_daily_limit is null or p_chess_daily_limit < 0 or p_chess_daily_limit > 100
     or p_scrabble_daily_limit is null or p_scrabble_daily_limit < 0 or p_scrabble_daily_limit > 100 then
    raise exception 'Daily game limits must be between 0 and 100.';
  end if;
  if jsonb_typeof(p_piano_stage_links) <> 'object' then raise exception 'Piano stage links must be supplied as an object.'; end if;
  v_links := jsonb_build_object(
    'stage1', coalesce(p_piano_stage_links->>'stage1', ''),
    'stage2', coalesce(p_piano_stage_links->>'stage2', ''),
    'stage3', coalesce(p_piano_stage_links->>'stage3', ''),
    'stage4', coalesce(p_piano_stage_links->>'stage4', '')
  );
  foreach v_key in array array['stage1','stage2','stage3','stage4'] loop
    v_url := v_links->>v_key;
    if v_url <> '' and (length(v_url) > 2048 or v_url !~ '^https://') then
      raise exception 'Each piano stage link must be a valid HTTPS URL.';
    end if;
  end loop;
  update public.mc_holiday_settings
  set holiday_start_date=p_holiday_start_date, holiday_end_date=p_holiday_end_date,
      piano_stage_links=v_links, chess_daily_limit=p_chess_daily_limit,
      scrabble_daily_limit=p_scrabble_daily_limit, updated_at=now(), updated_by=auth.uid()
  where id=true;
  insert into public.mc_director_audit_log (actor_user_id, action, target_type, target_id, details)
  values (auth.uid(), 'update_holiday_settings', 'holiday_settings', 'global',
    jsonb_build_object(
      'holiday_start_date', p_holiday_start_date, 'holiday_end_date', p_holiday_end_date,
      'piano_stages_configured', jsonb_build_array(
        v_links->>'stage1' <> '', v_links->>'stage2' <> '',
        v_links->>'stage3' <> '', v_links->>'stage4' <> ''
      ),
      'chess_daily_limit', p_chess_daily_limit, 'scrabble_daily_limit', p_scrabble_daily_limit
    ));
  return public.mc_director_get_holiday_settings();
end;
$$;

revoke all on function public.mc_director_get_holiday_settings() from public, anon;
revoke all on function public.mc_director_update_holiday_settings(date,date,jsonb,integer,integer) from public, anon;
grant execute on function public.mc_director_get_holiday_settings() to authenticated;
grant execute on function public.mc_director_update_holiday_settings(date,date,jsonb,integer,integer) to authenticated;
