-- Public reusable teacher tutorials and student-self-payment support.
alter table public.mc_teacher_tutorial_sessions
  add column if not exists access_mode text not null default 'private',
  add column if not exists public_link_slug text;

-- Historical invitations remain private; new public sessions must opt in explicitly.
update public.mc_teacher_tutorial_sessions set access_mode='private' where public_link_slug is null;

alter table public.mc_teacher_tutorial_sessions
  drop constraint if exists mc_teacher_tutorial_sessions_access_mode_check;
alter table public.mc_teacher_tutorial_sessions
  add constraint mc_teacher_tutorial_sessions_access_mode_check
  check (access_mode in ('public','private'));

create unique index if not exists mc_teacher_tutorial_sessions_public_link_slug_uidx
  on public.mc_teacher_tutorial_sessions(public_link_slug)
  where public_link_slug is not null;

alter table public.mc_teacher_tutorial_student_payments
  drop constraint if exists mc_teacher_tutorial_student_payments_payer_role_check;
alter table public.mc_teacher_tutorial_student_payments
  add constraint mc_teacher_tutorial_student_payments_payer_role_check
  check (payer_role = any (array['parent'::text,'teacher'::text,'student'::text]));
