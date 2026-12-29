-- Record the first answer for each formula question, including incorrect answers.
-- This prevents repeatedly trying options until the correct answer is guessed.
alter table public.mc_student_formula_practice_correct_answers
  rename to mc_student_formula_practice_answers;
alter table public.mc_student_formula_practice_answers
  add column chosen_index smallint check (chosen_index between 0 and 3),
  add column is_correct boolean not null default true;
