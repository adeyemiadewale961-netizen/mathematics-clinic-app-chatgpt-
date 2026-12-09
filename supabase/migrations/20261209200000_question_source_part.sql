alter table public.mc_question_bank
  add column if not exists source_part text;
comment on column public.mc_question_bank.source_part is
  'Optional printed section or part label from the original source, such as Section A or Part II.';
