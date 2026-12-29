-- Record the first answer for each formula question, including incorrect answers.
-- This prevents repeatedly trying options until the correct answer is guessed.
do $$
begin
  if to_regclass('public.mc_student_formula_practice_answers') is null
     and to_regclass('public.mc_student_formula_practice_correct_answers') is not null then
    alter table public.mc_student_formula_practice_correct_answers
      rename to mc_student_formula_practice_answers;
  end if;
end;
$$;

alter table public.mc_student_formula_practice_answers
  add column if not exists chosen_index smallint check (chosen_index between 0 and 3);
alter table public.mc_student_formula_practice_answers
  add column if not exists is_correct boolean not null default true;
