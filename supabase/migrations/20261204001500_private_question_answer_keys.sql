-- Keep correct answers out of the student-readable question table.
-- Review only: do not apply to production without separate approval.

create table if not exists public.mc_question_answers (
  question_id uuid primary key references public.mc_question_bank(id) on delete cascade,
  correct_answer text not null check (correct_answer in ('A','B','C','D','E')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.mc_question_answers (question_id, correct_answer)
select id, correct_answer
from public.mc_question_bank
where correct_answer is not null
on conflict (question_id) do update
set correct_answer = excluded.correct_answer;

alter table public.mc_question_bank
  drop constraint if exists mc_question_approved_has_answer;
alter table public.mc_question_bank
  drop column if exists correct_answer;

alter table public.mc_question_answers enable row level security;
drop policy if exists mc_question_answers_staff_read on public.mc_question_answers;
create policy mc_question_answers_staff_read
on public.mc_question_answers
for select to authenticated
using (public.mc_is_bank_staff());

revoke all on public.mc_question_answers from anon, authenticated;
grant select on public.mc_question_answers to authenticated;
grant all on public.mc_question_answers to service_role;

create or replace function public.mc_require_answer_before_question_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'approved' and not exists (
    select 1 from public.mc_question_answers a where a.question_id = new.id
  ) then
    raise exception 'A correct answer must be saved before a question can be approved'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists mc_question_answer_required_before_approval on public.mc_question_bank;
create trigger mc_question_answer_required_before_approval
before insert or update of status on public.mc_question_bank
for each row execute function public.mc_require_answer_before_question_approval();

drop trigger if exists mc_question_answers_set_updated_at on public.mc_question_answers;
create trigger mc_question_answers_set_updated_at
before update on public.mc_question_answers
for each row execute function public.set_updated_at();

comment on table public.mc_question_answers is
'Private answer key. Students cannot read this table; authorised staff and trusted service functions can.';
