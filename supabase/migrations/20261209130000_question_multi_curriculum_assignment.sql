-- One Question Bank record may serve multiple levels and curriculum topics.
-- Primary level/topic columns remain for backward compatibility with existing consumers.
alter table public.mc_question_bank
  add column if not exists additional_levels smallint[] not null default '{}',
  add column if not exists additional_topics text[] not null default '{}';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.mc_question_bank'::regclass
      and conname='mc_question_bank_additional_levels_valid'
  ) then
    alter table public.mc_question_bank
      add constraint mc_question_bank_additional_levels_valid
      check (
        cardinality(additional_levels) <= 2
        and additional_levels <@ array[1,2,3]::smallint[]
      );
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.mc_question_bank'::regclass
      and conname='mc_question_bank_additional_topics_valid'
  ) then
    alter table public.mc_question_bank
      add constraint mc_question_bank_additional_topics_valid
      check (
        cardinality(additional_topics) <= 20
        and array_position(additional_topics,'') is null
      );
  end if;
end $$;

create index if not exists mc_question_bank_additional_levels_gin
  on public.mc_question_bank using gin(additional_levels);
create index if not exists mc_question_bank_additional_topics_gin
  on public.mc_question_bank using gin(additional_topics);

comment on column public.mc_question_bank.additional_levels is
  'Additional academic levels served by this same question record; primary level remains in level.';
comment on column public.mc_question_bank.additional_topics is
  'Additional curriculum topics served by this same question record; primary topic remains in topic.';
