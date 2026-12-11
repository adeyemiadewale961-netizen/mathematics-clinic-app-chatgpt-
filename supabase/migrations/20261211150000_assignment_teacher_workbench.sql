create table if not exists public.mc_assignment_solution_submissions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.mc_assignment_orders(id) on delete restrict,
  teacher_user_id uuid not null references auth.users(id) on delete restrict,
  submission_number integer not null check(submission_number > 0),
  solution_text text not null check(length(btrim(solution_text)) between 20 and 12000),
  attachment_paths text[] not null default '{}'::text[] check(cardinality(attachment_paths) <= 5),
  status text not null default 'submitted' check(status in ('submitted','approved','revision_requested','rejected')),
  review_note text not null default '' check(length(review_note) <= 3000),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(order_id, submission_number),
  check((reviewed_at is null)=(reviewed_by is null))
);
create index if not exists mc_assignment_solution_submissions_order_idx
  on public.mc_assignment_solution_submissions(order_id,submission_number desc);
create index if not exists mc_assignment_solution_submissions_teacher_idx
  on public.mc_assignment_solution_submissions(teacher_user_id,created_at desc);
alter table public.mc_assignment_solution_submissions enable row level security;
revoke all on public.mc_assignment_solution_submissions from anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('mc-assignment-uploads','mc-assignment-uploads',false,26214400,array['image/jpeg','image/png','image/webp','application/pdf','video/mp4'])
on conflict(id) do update set public=false,file_size_limit=26214400,allowed_mime_types=excluded.allowed_mime_types;
