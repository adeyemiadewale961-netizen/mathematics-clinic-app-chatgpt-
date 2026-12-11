-- Additive assignment delivery lifecycle and live-session booking foundation.
-- No customer content or file bytes are stored in Supabase; only Drive IDs and metadata.
alter table public.mc_assignment_orders
  add column if not exists payment_status text not null default 'pending'
    check (payment_status in ('pending','paid','failed','refunded')),
  add column if not exists service_status text not null default 'pending'
    check (service_status in ('pending','in_progress','under_review','delivered','cancelled')),
  add column if not exists delivery_channel text
    check (delivery_channel in ('private_picture_link','youtube_link','live_session')),
  add column if not exists delivery_url text,
  add column if not exists delivered_at timestamptz,
  add column if not exists customer_delivery_confirmed_at timestamptz,
  add column if not exists drive_question_file_ids text[] not null default '{}',
  add column if not exists drive_solution_file_ids text[] not null default '{}',
  add column if not exists drive_cleanup_status text not null default 'not_ready'
    check (drive_cleanup_status in ('not_ready','pending_customer_confirmation','ready','deleted','failed'));

-- A successful charge is recorded separately from service completion.
update public.mc_assignment_orders
set payment_status = case when status in ('paid','queued','assigned','in_progress','review','completed') then 'paid'
                           when status='refunded' then 'refunded'
                           when status='payment_failed' then 'failed'
                           else 'pending' end,
    service_status = case when status='completed' then 'delivered'
                           when status in ('queued','assigned','in_progress','review') then 'in_progress'
                           when status='cancelled' then 'cancelled'
                           else 'pending' end
where payment_status='pending' and service_status='pending';

create table if not exists public.mc_live_session_bookings (
  id uuid primary key default gen_random_uuid(),
  customer_user_id uuid not null references auth.users(id) on delete restrict,
  learner_user_id uuid references auth.users(id) on delete restrict,
  academic_level smallint not null check (academic_level between 1 and 3),
  academic_stream text check (academic_stream in ('science','arts','commercial','primary','junior_secondary')),
  subject text not null,
  topic text not null,
  session_count smallint not null check (session_count between 1 and 4),
  minutes_per_session smallint not null default 30 check (minutes_per_session=30),
  preferred_slots jsonb not null default '[]'::jsonb
    check (jsonb_typeof(preferred_slots)='array' and jsonb_array_length(preferred_slots) between 1 and 6),
  attachment_drive_file_ids text[] not null default '{}',
  payment_provider text not null check (payment_provider in ('google_play','paystack')),
  payment_reference text unique,
  payment_status text not null default 'pending'
    check (payment_status in ('pending','paid','failed','refunded')),
  booking_status text not null default 'matching'
    check (booking_status in ('matching','awaiting_teacher','awaiting_customer_slot','confirmed','in_progress','completed','cancelled','reschedule_required')),
  assigned_teacher_user_id uuid references auth.users(id) on delete set null,
  teacher_offer_snapshot jsonb not null default '{}'::jsonb,
  scheduled_sessions jsonb not null default '[]'::jsonb,
  delivery_status text not null default 'pending'
    check (delivery_status in ('pending','completed')),
  cancellation_reason text,
  fault_party text check (fault_party in ('customer','teacher','clinic','network','none')),
  reschedule_count smallint not null default 0 check (reschedule_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists mc_live_session_customer_idx
  on public.mc_live_session_bookings(customer_user_id,created_at desc);
create index if not exists mc_live_session_match_idx
  on public.mc_live_session_bookings(booking_status,academic_level,subject,created_at);

create table if not exists public.mc_live_session_teacher_offers (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.mc_live_session_bookings(id) on delete cascade,
  teacher_user_id uuid not null references auth.users(id) on delete cascade,
  offer_status text not null default 'offered'
    check (offer_status in ('offered','accepted','declined','expired','withdrawn')),
  offered_at timestamptz not null default now(),
  responded_at timestamptz,
  unique(booking_id,teacher_user_id)
);
create index if not exists mc_live_teacher_offer_inbox_idx
  on public.mc_live_session_teacher_offers(teacher_user_id,offer_status,offered_at desc);

alter table public.mc_live_session_bookings enable row level security;
alter table public.mc_live_session_teacher_offers enable row level security;
drop policy if exists "customers read own live session bookings" on public.mc_live_session_bookings;
create policy "customers read own live session bookings" on public.mc_live_session_bookings
  for select to authenticated using (
    customer_user_id=auth.uid() or learner_user_id=auth.uid()
    or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])
  );
drop policy if exists "teachers read own live session offers" on public.mc_live_session_teacher_offers;
create policy "teachers read own live session offers" on public.mc_live_session_teacher_offers
  for select to authenticated using (teacher_user_id=auth.uid());
revoke all on public.mc_live_session_bookings from anon,authenticated;
grant select on public.mc_live_session_bookings to authenticated;
revoke all on public.mc_live_session_teacher_offers from anon,authenticated;
grant select on public.mc_live_session_teacher_offers to authenticated;
