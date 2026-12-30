-- Generate QB codes from topic and subtopic; refresh the code if either code segment changes.
create or replace function public.mc_assign_question_code()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_topic text;
  v_subtopic text;
  v_number bigint;
  v_refresh_code boolean := false;
begin
  if tg_op = 'INSERT' then
    v_refresh_code := new.question_code is null or btrim(new.question_code) = '';
  else
    v_refresh_code := new.topic is distinct from old.topic
      or new.subtopic is distinct from old.subtopic
      or (
        coalesce(nullif(btrim(new.subtopic), ''), '') = ''
        and new.method is distinct from old.method
      );
  end if;

  if v_refresh_code then
    v_topic := public.mc_question_acronym(new.topic);
    v_subtopic := public.mc_question_acronym(coalesce(nullif(btrim(new.subtopic), ''), nullif(btrim(new.method), ''), 'GENERAL'));
    v_number := nextval('public.mc_question_code_seq');
    new.question_code := 'QB-' || v_topic || '-' || v_subtopic || '-' || lpad(v_number::text, 5, '0');
  end if;

  new.tags := coalesce(new.tags, '{}');
  return new;
end;
$$;

drop trigger if exists mc_question_bank_assign_code on public.mc_question_bank;
create trigger mc_question_bank_assign_code
before insert or update of topic, subtopic, method on public.mc_question_bank
for each row execute function public.mc_assign_question_code();

comment on function public.mc_assign_question_code() is
  'Generates QB-[topic acronym]-[subtopic acronym]-[sequence], with method as a fallback when subtopic is blank; regenerates the code when the code segments change.';
