alter table public.mc_notifications
  add column if not exists is_important boolean not null default false;

create index if not exists mc_notifications_user_important_created_idx
  on public.mc_notifications (user_id, is_important, created_at desc);
