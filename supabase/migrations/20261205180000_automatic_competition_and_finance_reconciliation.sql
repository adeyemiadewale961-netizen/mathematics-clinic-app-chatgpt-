-- Automatic competition scheduling, idempotent invite rewards and teacher payout reconciliation.
-- This migration is committed for review; it is not applied to the live Supabase project.

alter table public.mc_notifications
  add column if not exists idempotency_key text;
create unique index if not exists mc_notifications_idempotency_key_uidx
  on public.mc_notifications(idempotency_key)
  where idempotency_key is not null;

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
       or (s.status = 'active' and s.started_at + make_interval(mins => s.duration_minutes) <= v_now)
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

create or replace function public.mc_accept_invite_and_reward(p_invite_code text, p_accepting_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invite public.mc_invites;
  v_wallet_result jsonb;
begin
  if p_accepting_user is null or p_invite_code is null or length(btrim(p_invite_code)) not between 8 and 32 then
    raise exception 'A valid invite code and accepting account are required' using errcode = '22023';
  end if;

  select * into v_invite
  from public.mc_invites
  where invite_code = upper(btrim(p_invite_code))
  for update;

  if not found or v_invite.status <> 'pending'
     or (v_invite.expires_at is not null and v_invite.expires_at <= now())
     or v_invite.inviter_user_id = p_accepting_user then
    raise exception 'Invitation is invalid, expired, or already used' using errcode = '23505';
  end if;

  update public.mc_invites
  set status = 'accepted', accepted_by = p_accepting_user, accepted_at = now()
  where id = v_invite.id;

  if v_invite.reward_coins > 0 then
    v_wallet_result := public.mc_wallet_post_transaction(
      v_invite.inviter_user_id, v_invite.reward_coins, 'invite_reward',
      'invite-reward:' || v_invite.id::text, p_accepting_user,
      'invite', v_invite.id::text,
      jsonb_build_object('accepted_by', p_accepting_user, 'invite_code', v_invite.invite_code)
    );
    insert into public.mc_notifications(user_id, category, title, body, payload, scheduled_for, sent_at, idempotency_key)
    values (v_invite.inviter_user_id, 'invite', 'Invitation reward credited',
      v_invite.reward_coins::text || ' coins have been credited for your accepted invitation.',
      jsonb_build_object('invite_id', v_invite.id, 'coins', v_invite.reward_coins),
      now(), now(), 'invite-reward-notice:' || v_invite.id::text)
    on conflict (idempotency_key) where idempotency_key is not null do nothing;
  end if;

  return jsonb_build_object('ok', true, 'invite_id', v_invite.id,
    'status', 'accepted', 'reward_coins', v_invite.reward_coins,
    'wallet', coalesce(v_wallet_result, '{}'::jsonb));
end;
$$;

revoke all on function public.mc_accept_invite_and_reward(text, uuid) from public, anon, authenticated;
grant execute on function public.mc_accept_invite_and_reward(text, uuid) to service_role;

create or replace function public.mc_reconcile_teacher_payout(
  p_teacher_user_id uuid,
  p_gross_amount_minor bigint,
  p_teacher_percent numeric,
  p_reference text,
  p_actor_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_teacher public.mc_teacher_profiles;
  v_teacher_gross bigint;
  v_tax bigint;
  v_payout bigint;
  v_commission bigint;
  v_currency char(3) := 'NGN';
  v_existing integer;
  v_expected integer;
begin
  if p_teacher_user_id is null or p_actor_user_id is null
     or p_gross_amount_minor <= 0
     or p_teacher_percent <= 0 or p_teacher_percent > 100
     or p_reference is null or length(btrim(p_reference)) not between 8 and 180 then
    raise exception 'Valid teacher, gross amount, percentage and reference are required' using errcode = '22023';
  end if;

  select * into v_teacher
  from public.mc_teacher_profiles
  where user_id = p_teacher_user_id
  for update;
  if not found or v_teacher.status <> 'approved' then
    raise exception 'Only an approved teacher can receive a payout' using errcode = '42501';
  end if;

  v_teacher_gross := round(p_gross_amount_minor * p_teacher_percent / 100.0);
  v_tax := round(v_teacher_gross * v_teacher.tax_percent / 100.0);
  v_payout := v_teacher_gross - v_tax;
  v_commission := p_gross_amount_minor - v_teacher_gross;

  v_expected := (case when v_payout > 0 then 1 else 0 end)
    + (case when v_tax > 0 then 1 else 0 end)
    + (case when v_commission > 0 then 1 else 0 end);
  select count(*) into v_existing from public.mc_finance_ledger
  where reference in (btrim(p_reference) || ':payout', btrim(p_reference) || ':tax', btrim(p_reference) || ':commission');
  if v_existing > 0 then
    if v_existing <> v_expected then
      raise exception 'Payout reference exists in an incomplete reconciliation' using errcode = '23505';
    end if;
    return jsonb_build_object('ok', true, 'duplicate', true, 'gross_amount_minor', p_gross_amount_minor,
      'teacher_gross_minor', v_teacher_gross, 'tax_minor', v_tax, 'payout_minor', v_payout,
      'commission_minor', v_commission);
  end if;

  if v_payout > 0 then
    insert into public.mc_finance_ledger(owner_user_id, actor_user_id, entry_type, category,
      amount_minor, currency, reference, related_user_id, metadata)
    values (p_teacher_user_id, p_actor_user_id, 'payout', 'teacher-net-payout', v_payout, v_currency,
      btrim(p_reference) || ':payout', p_teacher_user_id,
      jsonb_build_object('gross_amount_minor',p_gross_amount_minor,'teacher_percent',p_teacher_percent,'tax_percent',v_teacher.tax_percent));
  end if;
  if v_tax > 0 then
    insert into public.mc_finance_ledger(owner_user_id, actor_user_id, entry_type, category,
      amount_minor, currency, reference, related_user_id, metadata)
    values (null, p_actor_user_id, 'tax', 'teacher-withholding-tax', v_tax, v_currency,
      btrim(p_reference) || ':tax', p_teacher_user_id,
      jsonb_build_object('gross_amount_minor',p_gross_amount_minor,'teacher_percent',p_teacher_percent,'tax_percent',v_teacher.tax_percent));
  end if;
  if v_commission > 0 then
    insert into public.mc_finance_ledger(owner_user_id, actor_user_id, entry_type, category,
      amount_minor, currency, reference, related_user_id, metadata)
    values (null, p_actor_user_id, 'commission', 'clinic-commission', v_commission, v_currency,
      btrim(p_reference) || ':commission', p_teacher_user_id,
      jsonb_build_object('gross_amount_minor',p_gross_amount_minor,'teacher_percent',p_teacher_percent,'tax_percent',v_teacher.tax_percent));
  end if;

  return jsonb_build_object('ok', true, 'duplicate', false, 'gross_amount_minor', p_gross_amount_minor,
    'teacher_gross_minor', v_teacher_gross, 'tax_minor', v_tax, 'payout_minor', v_payout,
    'commission_minor', v_commission);
end;
$$;

revoke all on function public.mc_reconcile_teacher_payout(uuid, bigint, numeric, text, uuid) from public, anon, authenticated;
grant execute on function public.mc_reconcile_teacher_payout(uuid, bigint, numeric, text, uuid) to service_role;

create extension if not exists pg_cron;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('mc-competition-stage-runner', '* * * * *',
      'select public.mc_run_due_competition_stages();');
  end if;
exception when duplicate_object then
  null;
end;
$$;
