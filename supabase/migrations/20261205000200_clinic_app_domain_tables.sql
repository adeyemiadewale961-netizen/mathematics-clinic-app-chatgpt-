create or replace function public.mc_current_user_has_role(p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.user_roles ur where ur.user_id=auth.uid()
    and lower(ur.role)=any(select lower(x) from unnest(p_roles) x));
$$;
revoke all on function public.mc_current_user_has_role(text[]) from public, anon;
grant execute on function public.mc_current_user_has_role(text[]) to authenticated;

create table if not exists public.mc_assignments (
 id uuid primary key default gen_random_uuid(),
 teacher_user_id uuid not null references auth.users(id) on delete restrict,
 title text not null check(length(btrim(title)) between 1 and 240),
 instructions text not null default '', level smallint not null check(level between 1 and 3),
 due_at timestamptz, status text not null default 'published' check(status in ('draft','published','closed','archived')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.mc_assignment_submissions (
 id uuid primary key default gen_random_uuid(), assignment_id uuid not null references public.mc_assignments(id) on delete cascade,
 student_user_id uuid not null references auth.users(id) on delete restrict, answer_text text not null default '',
 attachment_path text, status text not null default 'submitted' check(status in ('submitted','reviewing','marked','returned')),
 score numeric(7,2), feedback text, submitted_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id), reviewed_at timestamptz, unique(assignment_id,student_user_id)
);
create table if not exists public.mc_messages (
 id uuid primary key default gen_random_uuid(), room_id text not null,
 sender_user_id uuid not null references auth.users(id) on delete restrict, body text not null default '',
 voice_path text, archived_at timestamptz, created_at timestamptz not null default now(),
 check(length(btrim(body))>0 or voice_path is not null)
);
create index if not exists mc_messages_room_created_idx on public.mc_messages(room_id,created_at desc);
create table if not exists public.mc_polls (
 id uuid primary key default gen_random_uuid(), room_id text not null,
 creator_user_id uuid not null references auth.users(id) on delete restrict,
 question text not null check(length(btrim(question)) between 1 and 1000),
 status text not null default 'open' check(status in ('open','closed','archived')), created_at timestamptz not null default now()
);
create table if not exists public.mc_poll_options (
 id uuid primary key default gen_random_uuid(), poll_id uuid not null references public.mc_polls(id) on delete cascade,
 option_text text not null check(length(btrim(option_text)) between 1 and 300),
 position smallint not null check(position between 0 and 19), unique(poll_id,position), unique(poll_id,id)
);
create table if not exists public.mc_poll_votes (
 poll_id uuid not null, option_id uuid not null, user_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(), primary key(poll_id,user_id),
 foreign key(poll_id,option_id) references public.mc_poll_options(poll_id,id) on delete cascade
);
create table if not exists public.mc_adverts (
 id uuid primary key default gen_random_uuid(), owner_user_id uuid not null references auth.users(id) on delete restrict,
 sponsor text not null check(length(btrim(sponsor)) between 1 and 200),
 message text not null check(length(btrim(message)) between 1 and 4000),
 audience text not null default 'all', duration_days integer not null default 1 check(duration_days between 1 and 365),
 priority smallint not null default 0 check(priority between 0 and 10),
 status text not null default 'requested' check(status in ('requested','pending_review','approved','scheduled','published','rejected','expired')),
 payment_reference text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.mc_video_clips (
 id uuid primary key default gen_random_uuid(), owner_user_id uuid not null references auth.users(id) on delete restrict,
 title text not null check(length(btrim(title)) between 1 and 240), storage_path text, public_url text,
 status text not null default 'pending' check(status in ('pending','approved','rejected','uploaded','archived')),
 review_note text, reviewed_by uuid references auth.users(id), reviewed_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.mc_video_clip_votes (
 clip_id uuid not null references public.mc_video_clips(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now(),
 primary key(clip_id,user_id)
);
create table if not exists public.mc_counseling_requests (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete restrict,
 topic text not null check(length(btrim(topic)) between 1 and 1000), preferred_time text not null default '',
 status text not null default 'pending' check(status in ('pending','scheduled','completed','cancelled')),
 created_at timestamptz not null default now()
);
create table if not exists public.mc_association_posts (
 id uuid primary key default gen_random_uuid(), association_id text not null,
 author_user_id uuid not null references auth.users(id) on delete restrict,
 body text not null check(length(btrim(body)) between 1 and 10000),
 status text not null default 'published' check(status in ('draft','published','removed')), created_at timestamptz not null default now()
);
create table if not exists public.mc_research_submissions (
 id uuid primary key default gen_random_uuid(), owner_user_id uuid not null references auth.users(id) on delete restrict,
 title text not null, questions jsonb not null default '[]'::jsonb check(jsonb_typeof(questions)='array'),
 audio_path text, status text not null default 'pending' check(status in ('pending','approved','rejected','shared')),
 review_note text, reviewed_by uuid references auth.users(id), reviewed_at timestamptz, created_at timestamptz not null default now()
);

alter table public.mc_assignments enable row level security;
alter table public.mc_assignment_submissions enable row level security;
alter table public.mc_messages enable row level security;
alter table public.mc_polls enable row level security;
alter table public.mc_poll_options enable row level security;
alter table public.mc_poll_votes enable row level security;
alter table public.mc_adverts enable row level security;
alter table public.mc_video_clips enable row level security;
alter table public.mc_video_clip_votes enable row level security;
alter table public.mc_counseling_requests enable row level security;
alter table public.mc_association_posts enable row level security;
alter table public.mc_research_submissions enable row level security;

create policy "assignments visible to members and owned teacher" on public.mc_assignments for select to authenticated using(status='published' or teacher_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "teachers create own assignments" on public.mc_assignments for insert to authenticated with check(teacher_user_id=auth.uid() and public.mc_current_user_has_role(array['teacher','director','manager','admin','lead','lead_admin']));
create policy "teachers and staff update assignments" on public.mc_assignments for update to authenticated using(teacher_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])) with check(teacher_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "students see own submissions and teachers see assignment submissions" on public.mc_assignment_submissions for select to authenticated using(student_user_id=auth.uid() or exists(select 1 from public.mc_assignments a where a.id=assignment_id and a.teacher_user_id=auth.uid()) or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "students submit own work" on public.mc_assignment_submissions for insert to authenticated with check(student_user_id=auth.uid());
create policy "assigned teachers and staff review submissions" on public.mc_assignment_submissions for update to authenticated using(exists(select 1 from public.mc_assignments a where a.id=assignment_id and a.teacher_user_id=auth.uid()) or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])) with check(exists(select 1 from public.mc_assignments a where a.id=assignment_id and a.teacher_user_id=auth.uid()) or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "messages visible to sender and staff until room membership is connected" on public.mc_messages for select to authenticated using(sender_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "members send as themselves" on public.mc_messages for insert to authenticated with check(sender_user_id=auth.uid());
create policy "sender or staff archive messages" on public.mc_messages for update to authenticated using(sender_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])) with check(sender_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "polls visible to creator and staff until room membership is connected" on public.mc_polls for select to authenticated using(creator_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "members create polls" on public.mc_polls for insert to authenticated with check(creator_user_id=auth.uid());
create policy "poll creator or staff manage polls" on public.mc_polls for update to authenticated using(creator_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])) with check(creator_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "poll options visible when poll is visible" on public.mc_poll_options for select to authenticated using(exists(select 1 from public.mc_polls p where p.id=poll_id and (p.creator_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))));
create policy "poll creator manages options" on public.mc_poll_options for insert to authenticated with check(exists(select 1 from public.mc_polls p where p.id=poll_id and p.creator_user_id=auth.uid()));
create policy "poll votes visible when poll is visible" on public.mc_poll_votes for select to authenticated using(exists(select 1 from public.mc_polls p where p.id=poll_id and (p.creator_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']))));
create policy "members vote once" on public.mc_poll_votes for insert to authenticated with check(user_id=auth.uid());
create policy "adverts visible to owner and staff" on public.mc_adverts for select to authenticated using(owner_user_id=auth.uid() or status in ('approved','scheduled','published') or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "members request adverts" on public.mc_adverts for insert to authenticated with check(owner_user_id=auth.uid());
create policy "staff manage advert status" on public.mc_adverts for update to authenticated using(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])) with check(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "video clips visible to owner and members when approved" on public.mc_video_clips for select to authenticated using(owner_user_id=auth.uid() or status in ('approved','uploaded') or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "members submit own clips" on public.mc_video_clips for insert to authenticated with check(owner_user_id=auth.uid());
create policy "staff manage clip review" on public.mc_video_clips for update to authenticated using(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])) with check(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "clip votes visible to members" on public.mc_video_clip_votes for select to authenticated using(true);
create policy "members vote as themselves" on public.mc_video_clip_votes for insert to authenticated with check(user_id=auth.uid());
create policy "users see own counseling requests and staff see all" on public.mc_counseling_requests for select to authenticated using(user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "users create own counseling requests" on public.mc_counseling_requests for insert to authenticated with check(user_id=auth.uid());
create policy "staff manage counseling requests" on public.mc_counseling_requests for update to authenticated using(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])) with check(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "association posts visible to members" on public.mc_association_posts for select to authenticated using(status='published' or author_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "members author association posts" on public.mc_association_posts for insert to authenticated with check(author_user_id=auth.uid());
create policy "staff moderate association posts" on public.mc_association_posts for update to authenticated using(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])) with check(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
create policy "research owner and staff can read" on public.mc_research_submissions for select to authenticated using(owner_user_id=auth.uid() or public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin','teacher']));
create policy "eligible members submit research" on public.mc_research_submissions for insert to authenticated with check(owner_user_id=auth.uid() and public.mc_current_user_has_role(array['teacher','parent','director','manager','admin','lead','lead_admin']));
create policy "staff review research" on public.mc_research_submissions for update to authenticated using(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin'])) with check(public.mc_current_user_has_role(array['director','manager','admin','lead','lead_admin']));
