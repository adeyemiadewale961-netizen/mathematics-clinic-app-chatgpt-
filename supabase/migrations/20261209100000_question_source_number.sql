-- Preserve the original examination question number separately from the
-- generated Mathematics Clinic question code and competition sequence.
alter table public.mc_question_bank
  add column if not exists source_question_number text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.mc_question_bank'::regclass
      and conname = 'mc_question_bank_source_question_number_length'
  ) then
    alter table public.mc_question_bank
      add constraint mc_question_bank_source_question_number_length
      check (
        source_question_number is null
        or length(btrim(source_question_number)) between 1 and 40
      );
  end if;
end $$;

comment on column public.mc_question_bank.source_question_number is
  'Original question number from the source examination paper/book; not the Clinic question code or competition sequence.';
