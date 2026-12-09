-- Normal Local Competitions are untimed. Only Countdown Local Competitions
-- are automatically closed by the competition-stage scheduler.

create or replace function public.mc_run_due_competition_stages()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stage record;
  v_next record;
  v_started integer := 0;
  v_completed integer := 0;
  v_now timestamptz := clock_timestamp();
begin
  for v_stage in
    select s.id, s.competition_id, s.stage_number, s.title, s.duration_minutes, s.status,
           s.scheduled_start, s.started_at, c.title as competition_title
    from public.mc_competition_stages s
    join public.mc_competitions c on c.id = s.competition_id
    where (s.status = 'scheduled' and s.scheduled_start <= v_now)
       or (
         s.status = 'active'
         and s.started_at + make_interval(mins => s.duration_minutes) <= v_now
         and not (
           c.competition_tier = 'local'
           and coalesce(c.settings->>'mode', 'normal') = 'normal'
         )
       )
    order by s.scheduled_start nulls first, s.stage_number
    for update of s skip locked
  loop
    if v_stage.status = 'scheduled' then
      update public.mc_competition_stages
      set status = 'active', started_at = coalesce(started_at, v_now)
      where id = v_stage.id and status = 'scheduled';

      update public.mc_competitions
      set status = 'active', current_stage = v_stage.stage_number, updated_at = v_now
      where id = v_stage.competition_id;

      insert into public.mc_competition_events(competition_id, stage_id, event_type, payload)
      values (v_stage.competition_id, v_stage.id, 'stage_auto_started',
        jsonb_build_object('stage_number', v_stage.stage_number, 'started_at', v_now))
      on conflict do nothing;

      insert into public.mc_notifications(user_id, category, title, body, payload, scheduled_for, sent_at, idempotency_key)
      select distinct e.user_id, 'competition', 'Competition stage started',
        v_stage.competition_title || ' — ' || v_stage.title || ' is now live.',
        jsonb_build_object('competition_id', v_stage.competition_id, 'stage_id', v_stage.id, 'stage_number', v_stage.stage_number),
        v_now, v_now, 'stage-start:' || v_stage.id::text || ':' || e.user_id::text
      from public.mc_competition_entries e
      where e.stage_id = v_stage.id
      on conflict (idempotency_key) where idempotency_key is not null do nothing;
      v_started := v_started + 1;
    elsif v_stage.status = 'active' then
      update public.mc_competition_stages
      set status = 'completed', completed_at = v_now
      where id = v_stage.id and status = 'active';

      select s.id, s.stage_number, s.title, s.scheduled_start
      into v_next
      from public.mc_competition_stages s
      where s.competition_id = v_stage.competition_id
        and s.stage_number = v_stage.stage_number + 1
      for update;

      if found then
        update public.mc_competition_stages
        set status = 'scheduled',
            scheduled_start = coalesce(scheduled_start, v_now + interval '1 minute')
        where id = v_next.id and status in ('pending','scheduled');

        update public.mc_competitions
        set status = 'scheduled', current_stage = v_next.stage_number,
            updated_at = v_now
        where id = v_stage.competition_id;
      else
        update public.mc_competitions
        set status = 'completed', current_stage = v_stage.stage_number,
            updated_at = v_now
        where id = v_stage.competition_id;
      end if;

      insert into public.mc_competition_events(competition_id, stage_id, event_type, payload)
      values (v_stage.competition_id, v_stage.id, 'stage_auto_completed',
        jsonb_build_object('stage_number', v_stage.stage_number, 'next_stage', v_next.stage_number, 'completed_at', v_now))
      on conflict do nothing;

      insert into public.mc_notifications(user_id, category, title, body, payload, scheduled_for, sent_at, idempotency_key)
      select distinct e.user_id, 'competition', 'Competition stage completed',
        v_stage.competition_title || ' — ' || v_stage.title || ' has ended.',
        jsonb_build_object('competition_id', v_stage.competition_id, 'stage_id', v_stage.id,
          'next_stage', v_next.stage_number),
        v_now, v_now, 'stage-end:' || v_stage.id::text || ':' || e.user_id::text
      from public.mc_competition_entries e
      where e.stage_id = v_stage.id
      on conflict (idempotency_key) where idempotency_key is not null do nothing;
      v_completed := v_completed + 1;
    end if;
  end loop;
  return jsonb_build_object('started', v_started, 'completed', v_completed, 'checked_at', v_now);
end;
$$;

revoke all on function public.mc_run_due_competition_stages() from public, anon, authenticated;
grant execute on function public.mc_run_due_competition_stages() to service_role;
