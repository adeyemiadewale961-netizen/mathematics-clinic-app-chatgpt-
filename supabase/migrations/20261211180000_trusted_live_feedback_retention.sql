-- An approved solution is still Pending for the customer until delivery is complete.
alter table public.mc_assignment_orders
  drop constraint if exists mc_assignment_orders_status_check;
alter table public.mc_assignment_orders
  add constraint mc_assignment_orders_status_check
  check (status in ('awaiting_payment','payment_pending','paid','queued','assigned','in_progress','review','approved_pending_delivery','completed','cancelled','refunded','payment_failed'));

-- Director-controlled trust, customer feedback and private-content retention.
-- This migration is additive and does not open assignment checkout.

create table if not exists public.mc_trusted_live_teachers (
  teacher_user_id uuid primary key references auth.users(id) on delete restrict,
  trusted boolean not null default true,
  trust_note text not null default '' check (length(trust_note) <= 500),
  trusted_by uuid not null references auth.users(id),
  trusted_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id),
  revoked_at timestamptz,
  check ((trusted and revoked_at is null and revoked_by is null)
      or (not trusted and revoked_at is not null and revoked_by is not null))
);
alter table public.mc_trusted_live_teachers enable row level security;
revoke all on public.mc_trusted_live_teachers from anon, authenticated;
grant select, insert, update, delete on public.mc_trusted_live_teachers to authenticated;
create policy "teachers see own live trust status" on public.mc_trusted_live_teachers
  for select to authenticated using (teacher_user_id = auth.uid());
create policy "director manages trusted live teachers" on public.mc_trusted_live_teachers
  for all to authenticated
  using (public.mc_current_user_has_role(array['director']))
  with check (public.mc_current_user_has_role(array['director']));

-- Live selection is manual only. A teacher must be explicitly trusted by the Director.
alter table public.mc_live_session_bookings
  alter column booking_status set default 'awaiting_director_selection',
  add column if not exists assignment_method text not null default 'manual_director'
    check (assignment_method = 'manual_director'),
  add column if not exists approved_at timestamptz,
  add column if not exists feedback_received_at timestamptz,
  add column if not exists content_deleted_at timestamptz,
  add column if not exists cleanup_due_at timestamptz;
alter table public.mc_live_session_bookings
  drop constraint if exists mc_live_session_bookings_booking_status_check;
alter table public.mc_live_session_bookings
  add constraint mc_live_session_bookings_booking_status_check
  check (booking_status in ('awaiting_director_selection','awaiting_teacher','awaiting_customer_slot','confirmed','in_progress','completed','cancelled','reschedule_required'));

create or replace function public.mc_enforce_trusted_live_teacher()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_table_name = 'mc_live_session_bookings' then
    if new.assigned_teacher_user_id is not null and not exists (
      select 1 from public.mc_trusted_live_teachers t
      where t.teacher_user_id = new.assigned_teacher_user_id
        and t.trusted = true and t.revoked_at is null
    ) then
      raise exception 'Live sessions may only be assigned to a Director-trusted teacher.';
    end if;
  elsif tg_table_name = 'mc_live_session_teacher_offers' then
    -- Director revocation must be able to withdraw old offers after trust is removed.
    if new.offer_status <> 'withdrawn' and not exists (
      select 1 from public.mc_trusted_live_teachers t
      where t.teacher_user_id = new.teacher_user_id
        and t.trusted = true and t.revoked_at is null
    ) then
      raise exception 'Live-session offers may only be sent to Director-trusted teachers.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.mc_enforce_trusted_live_teacher() from public, anon, authenticated;
drop trigger if exists mc_live_booking_trusted_teacher_guard on public.mc_live_session_bookings;
create trigger mc_live_booking_trusted_teacher_guard
  before insert or update of assigned_teacher_user_id on public.mc_live_session_bookings
  for each row execute function public.mc_enforce_trusted_live_teacher();
drop trigger if exists mc_live_offer_trusted_teacher_guard on public.mc_live_session_teacher_offers;
create trigger mc_live_offer_trusted_teacher_guard
  before insert or update of teacher_user_id, offer_status on public.mc_live_session_teacher_offers
  for each row execute function public.mc_enforce_trusted_live_teacher();

-- Feedback supports each assignment, live session, recorded video, lesson and section.
-- target_key accepts UUIDs or stable YouTube/content identifiers without storing media.
create table if not exists public.mc_customer_feedback (
  id uuid primary key default gen_random_uuid(),
  customer_user_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('assignment','live_session','recorded_video','lesson','section')),
  target_key text not null check (length(btrim(target_key)) between 1 and 160),
  feedback_text text not null check (length(btrim(feedback_text)) between 1 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(customer_user_id,target_type,target_key)
);
create index if not exists mc_customer_feedback_target_idx
  on public.mc_customer_feedback(target_type,target_key,created_at desc);
alter table public.mc_customer_feedback enable row level security;
revoke all on public.mc_customer_feedback from anon, authenticated;
grant select, insert, update on public.mc_customer_feedback to authenticated;
create policy "customers manage own feedback" on public.mc_customer_feedback
  for all to authenticated
  using (customer_user_id = auth.uid())
  with check (customer_user_id = auth.uid());
create policy "director reads customer feedback" on public.mc_customer_feedback
  for select to authenticated
  using (public.mc_current_user_has_role(array['director']));

-- The Director can pause/resume automated deletion globally. Default is ON:
-- delete immediately after feedback following approval, otherwise after 24 hours.
create table if not exists public.mc_content_retention_settings (
  singleton boolean primary key default true check (singleton),
  auto_delete_enabled boolean not null default true,
  delete_after_feedback boolean not null default true,
  fallback_hours integer not null default 24 check (fallback_hours between 1 and 720),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.mc_content_retention_settings(singleton)
values (true) on conflict (singleton) do nothing;
alter table public.mc_content_retention_settings enable row level security;
revoke all on public.mc_content_retention_settings from anon, authenticated;
grant select, update on public.mc_content_retention_settings to authenticated;
create policy "director controls content retention" on public.mc_content_retention_settings
  for all to authenticated
  using (public.mc_current_user_has_role(array['director']))
  with check (public.mc_current_user_has_role(array['director']));

-- Queue stores only references needed by the private cleanup worker, never file bytes or question text.
alter table public.mc_customer_feedback
  alter column feedback_text drop not null,
  add column if not exists content_deleted_at timestamptz;

create table if not exists public.mc_private_content_cleanup_queue (
  id uuid primary key default gen_random_uuid(),
  object_type text not null check (object_type in ('assignment_order','solution_submission','assignment_submission','live_session')),
  object_id uuid not null,
  drive_file_ids text[] not null default '{}',
  due_at timestamptz not null,
  cleanup_status text not null default 'pending' check (cleanup_status in ('pending','processing','deleted','failed','cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error_code text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique(object_type,object_id)
);
create index if not exists mc_private_cleanup_due_idx
  on public.mc_private_content_cleanup_queue(due_at) where cleanup_status='pending';
alter table public.mc_private_content_cleanup_queue enable row level security;
revoke all on public.mc_private_content_cleanup_queue from anon, authenticated;

-- Once a customer has downloaded/received the answer, the service can erase source text.
-- Keep only payment, order status, timestamps and Drive identifiers/audit metadata.
alter table public.mc_assignment_orders
  alter column question_text drop not null,
  drop constraint if exists mc_assignment_orders_question_text_check,
  add column if not exists approved_at timestamptz,
  add column if not exists feedback_received_at timestamptz,
  add column if not exists content_deleted_at timestamptz,
  add column if not exists cleanup_due_at timestamptz;
alter table public.mc_assignment_solution_submissions
  alter column solution_text drop not null,
  drop constraint if exists mc_assignment_solution_submissions_solution_text_check,
  add column if not exists content_deleted_at timestamptz;

-- Keep a private 24-hour fallback queue. Feedback received after approval moves
-- the relevant cleanup deadline forward to now; a Director can pause the worker.
alter table public.mc_assignment_solution_submissions
  add column if not exists drive_solution_file_ids text[] not null default '{}';

-- Ordinary teacher-set homework also follows the same short-lived private-content policy.
alter table public.mc_assignment_submissions
  alter column answer_text drop not null,
  alter column feedback drop not null,
  add column if not exists drive_file_ids text[] not null default '{}',
  add column if not exists approved_at timestamptz,
  add column if not exists feedback_received_at timestamptz,
  add column if not exists content_deleted_at timestamptz,
  add column if not exists cleanup_due_at timestamptz;

create or replace function public.mc_queue_approved_assignment_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  retention public.mc_content_retention_settings%rowtype;
  due timestamptz;
  submission record;
begin
  select * into retention from public.mc_content_retention_settings where singleton = true;
  if tg_table_name = 'mc_assignment_orders' and new.status = 'completed'
     and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    due := now() + make_interval(hours => retention.fallback_hours);
    update public.mc_assignment_orders set approved_at=coalesce(approved_at,now()), cleanup_due_at=due
      where id=new.id;
    insert into public.mc_private_content_cleanup_queue(object_type,object_id,drive_file_ids,due_at)
      values ('assignment_order',new.id,coalesce(new.drive_question_file_ids,'{}') || coalesce(new.drive_solution_file_ids,'{}') || case when new.private_drive_file_id is null then '{}'::text[] else array[new.private_drive_file_id] end,due)
      on conflict (object_type,object_id) do update set drive_file_ids=excluded.drive_file_ids,due_at=least(mc_private_content_cleanup_queue.due_at,excluded.due_at),cleanup_status='pending';
    for submission in
      select id,drive_solution_file_ids from public.mc_assignment_solution_submissions
      where order_id=new.id and status='approved'
    loop
      insert into public.mc_private_content_cleanup_queue(object_type,object_id,drive_file_ids,due_at)
        values ('solution_submission',submission.id,coalesce(submission.drive_solution_file_ids,'{}'),due)
        on conflict (object_type,object_id) do update set drive_file_ids=excluded.drive_file_ids,due_at=least(mc_private_content_cleanup_queue.due_at,excluded.due_at),cleanup_status='pending';
    end loop;
  elsif tg_table_name = 'mc_live_session_bookings' and new.booking_status='completed'
     and (tg_op = 'INSERT' or old.booking_status is distinct from new.booking_status) then
    due := now() + make_interval(hours => retention.fallback_hours);
    update public.mc_live_session_bookings set approved_at=coalesce(approved_at,now()),cleanup_due_at=due
      where id=new.id;
    insert into public.mc_private_content_cleanup_queue(object_type,object_id,drive_file_ids,due_at)
      values ('live_session',new.id,coalesce(new.attachment_drive_file_ids,'{}'),due)
      on conflict (object_type,object_id) do update set drive_file_ids=excluded.drive_file_ids,due_at=least(mc_private_content_cleanup_queue.due_at,excluded.due_at),cleanup_status='pending';
  end if;
  return new;
end;
$$;
revoke all on function public.mc_queue_approved_assignment_cleanup() from public, anon, authenticated;
drop trigger if exists mc_assignment_order_cleanup_schedule on public.mc_assignment_orders;
create trigger mc_assignment_order_cleanup_schedule
  after insert or update of status on public.mc_assignment_orders
  for each row execute function public.mc_queue_approved_assignment_cleanup();
drop trigger if exists mc_live_booking_cleanup_schedule on public.mc_live_session_bookings;
create trigger mc_live_booking_cleanup_schedule
  after insert or update of booking_status on public.mc_live_session_bookings
  for each row execute function public.mc_queue_approved_assignment_cleanup();

create or replace function public.mc_queue_marked_assignment_submission_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare retention public.mc_content_retention_settings%rowtype; due timestamptz;
begin
  select * into retention from public.mc_content_retention_settings where singleton=true;
  if new.status='marked' and (tg_op='INSERT' or old.status is distinct from new.status) then
    due := now() + make_interval(hours => retention.fallback_hours);
    update public.mc_assignment_submissions set approved_at=coalesce(approved_at,now()),cleanup_due_at=due where id=new.id;
    insert into public.mc_private_content_cleanup_queue(object_type,object_id,drive_file_ids,due_at)
      values ('assignment_submission',new.id,coalesce(new.drive_file_ids,'{}'),due)
      on conflict (object_type,object_id) do update set drive_file_ids=excluded.drive_file_ids,due_at=least(mc_private_content_cleanup_queue.due_at,excluded.due_at),cleanup_status='pending';
  end if;
  return new;
end;
$$;
revoke all on function public.mc_queue_marked_assignment_submission_cleanup() from public, anon, authenticated;
drop trigger if exists mc_assignment_submission_cleanup_schedule on public.mc_assignment_submissions;
create trigger mc_assignment_submission_cleanup_schedule
  after insert or update of status on public.mc_assignment_submissions
  for each row execute function public.mc_queue_marked_assignment_submission_cleanup();

-- Backfill any already-approved records so enabling the worker later does not miss them.
insert into public.mc_private_content_cleanup_queue(object_type,object_id,drive_file_ids,due_at)
select 'assignment_order',o.id,coalesce(o.drive_question_file_ids,'{}') || coalesce(o.drive_solution_file_ids,'{}') || case when o.private_drive_file_id is null then '{}'::text[] else array[o.private_drive_file_id] end,
       coalesce(o.cleanup_due_at,now()+interval '24 hours')
from public.mc_assignment_orders o
where o.status='completed' and o.content_deleted_at is null
on conflict (object_type,object_id) do nothing;

insert into public.mc_private_content_cleanup_queue(object_type,object_id,drive_file_ids,due_at)
select 'solution_submission',s.id,coalesce(s.drive_solution_file_ids,'{}'),
       coalesce(o.cleanup_due_at,now()+interval '24 hours')
from public.mc_assignment_solution_submissions s
join public.mc_assignment_orders o on o.id=s.order_id
where o.status='completed' and s.status='approved' and s.content_deleted_at is null
on conflict (object_type,object_id) do nothing;

insert into public.mc_private_content_cleanup_queue(object_type,object_id,drive_file_ids,due_at)
select 'assignment_submission',s.id,coalesce(s.drive_file_ids,'{}'),
       coalesce(s.cleanup_due_at,now()+interval '24 hours')
from public.mc_assignment_submissions s
where s.status='marked' and s.content_deleted_at is null
on conflict (object_type,object_id) do nothing;

insert into public.mc_private_content_cleanup_queue(object_type,object_id,drive_file_ids,due_at)
select 'live_session',b.id,coalesce(b.attachment_drive_file_ids,'{}'),
       coalesce(b.cleanup_due_at,now()+interval '24 hours')
from public.mc_live_session_bookings b
where b.booking_status='completed' and b.content_deleted_at is null
on conflict (object_type,object_id) do nothing;

create or replace function public.mc_feedback_advance_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare target uuid; retention public.mc_content_retention_settings%rowtype;
begin
  select * into retention from public.mc_content_retention_settings where singleton=true;
  if new.target_type in ('assignment','recorded_video') and new.target_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    target := new.target_key::uuid;
    update public.mc_assignment_orders set feedback_received_at=coalesce(feedback_received_at,now()),cleanup_due_at=case when coalesce(retention.delete_after_feedback,true) then now() else cleanup_due_at end
      where id=target and status='completed';
    update public.mc_assignment_submissions set feedback_received_at=coalesce(feedback_received_at,now()),cleanup_due_at=case when coalesce(retention.delete_after_feedback,true) then now() else cleanup_due_at end
      where id=target and status='marked';
    if coalesce(retention.delete_after_feedback,true) then
      update public.mc_private_content_cleanup_queue set due_at=now()
        where object_type='assignment_submission' and object_id=target and cleanup_status='pending';
    end if;

    if coalesce(retention.delete_after_feedback,true) then
      update public.mc_private_content_cleanup_queue set due_at=now()
        where object_type='assignment_order' and object_id=target and cleanup_status='pending';
      update public.mc_private_content_cleanup_queue q set due_at=now()
        from public.mc_assignment_solution_submissions s
        where q.object_type='solution_submission' and q.object_id=s.id and s.order_id=target and q.cleanup_status='pending';
    end if;
  elsif new.target_type='live_session' and new.target_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    target := new.target_key::uuid;
    update public.mc_live_session_bookings set feedback_received_at=coalesce(feedback_received_at,now()),cleanup_due_at=case when coalesce(retention.delete_after_feedback,true) then now() else cleanup_due_at end
      where id=target and booking_status='completed';
    if coalesce(retention.delete_after_feedback,true) then
      update public.mc_private_content_cleanup_queue set due_at=now()
        where object_type='live_session' and object_id=target and cleanup_status='pending';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.mc_feedback_advance_cleanup() from public, anon, authenticated;
drop trigger if exists mc_customer_feedback_cleanup_trigger on public.mc_customer_feedback;
create trigger mc_customer_feedback_cleanup_trigger
  after insert or update of feedback_text on public.mc_customer_feedback
  for each row execute function public.mc_feedback_advance_cleanup();

-- Director-only operational audit for trust and retention controls.
create table if not exists public.mc_director_controls_audit (
  id bigint generated always as identity primary key,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('live_teacher_trusted','live_teacher_untrusted','live_teacher_assigned','content_retention_settings_changed')),
  target_user_id uuid references auth.users(id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists mc_director_controls_audit_created_idx
  on public.mc_director_controls_audit(created_at desc);
alter table public.mc_director_controls_audit enable row level security;
revoke all on public.mc_director_controls_audit from anon, authenticated;
