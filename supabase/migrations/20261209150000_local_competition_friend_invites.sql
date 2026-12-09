-- Private, always-available friend invitations for Local Competition.
-- Invitation targets are resolved to an existing active Clinic student account;
-- raw phone numbers are never retained in this table.

create table if not exists public.mc_local_competition_invites (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.mc_competitions(id) on delete cascade,
  inviter_user_id uuid not null references auth.users(id) on delete cascade,
  invitee_user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','accepted','declined','revoked')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (competition_id, invitee_user_id),
  check (inviter_user_id <> invitee_user_id)
);

create index if not exists mc_local_competition_invites_inbox_idx
  on public.mc_local_competition_invites(invitee_user_id,status,created_at desc);
create index if not exists mc_local_competition_invites_outbox_idx
  on public.mc_local_competition_invites(inviter_user_id,created_at desc);

alter table public.mc_local_competition_invites enable row level security;
revoke all on public.mc_local_competition_invites from anon,authenticated;
grant all on public.mc_local_competition_invites to service_role;

comment on table public.mc_local_competition_invites is
  'Private local-competition invitations. Phone/Clinic ID lookups resolve to auth user IDs; raw phone numbers are not persisted.';
