-- Question Bank taxonomy, immutable revision lineage and stable QB identifiers.
-- Committed for review; deployment remains a separately approved operation.
alter table public.mc_question_bank
  add column if not exists method text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists parent_question_id uuid references public.mc_question_bank(id) on delete set null;

create index if not exists mc_question_bank_tags_gin_idx
  on public.mc_question_bank using gin(tags);
create index if not exists mc_question_bank_code_idx
  on public.mc_question_bank(question_code);
create index if not exists mc_question_bank_parent_idx
  on public.mc_question_bank(parent_question_id);

create sequence if not exists public.mc_question_code_seq;
select setval(
  'public.mc_question_code_seq',
  coalesce(max(nullif(substring(question_code from '([0-9]+) public.mc_question_acronym(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(upper(left(string_agg(left(part, 1), '' order by ord), 6)), ''), 'GEN')
  from regexp_split_to_table(coalesce(p_value, ''), '[^[:alnum:]]+') with ordinality as words(part, ord)
  where part <> '';
$$;

create or replace function public.mc_assign_question_code()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_topic text;
  v_method text;
  v_number bigint;
begin
  if new.question_code is null or btrim(new.question_code) = '' then
    v_topic := public.mc_question_acronym(new.topic);
    v_method := public.mc_question_acronym(coalesce(nullif(new.method, ''), nullif(new.subtopic, ''), 'GENERAL'));
    v_number := nextval('public.mc_question_code_seq');
    new.question_code := 'QB-' || v_topic || '-' || v_method || '-' || lpad(v_number::text, 5, '0');
  end if;
  new.tags := coalesce(new.tags, '{}');
  return new;
end;
$$;

drop trigger if exists mc_question_bank_assign_code on public.mc_question_bank;
create trigger mc_question_bank_assign_code
before insert on public.mc_question_bank
for each row execute function public.mc_assign_question_code();

comment on column public.mc_question_bank.tags is 'Normalised searchable labels used for Question Bank filtering.';
comment on column public.mc_question_bank.method is 'Solution method or subtopic acronym source used in QB question codes.';
comment on column public.mc_question_bank.parent_question_id is 'Approved source question for a new editable draft revision.';
), '')::bigint), 0) + 1,
  false
)
from public.mc_question_bank
where question_code is not null;

create or replace function public.mc_question_acronym(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(upper(left(string_agg(left(part, 1), '' order by ord), 6)), ''), 'GEN')
  from regexp_split_to_table(coalesce(p_value, ''), '[^[:alnum:]]+') with ordinality as words(part, ord)
  where part <> '';
$$;

create or replace function public.mc_assign_question_code()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_topic text;
  v_method text;
  v_number bigint;
begin
  if new.question_code is null or btrim(new.question_code) = '' then
    v_topic := public.mc_question_acronym(new.topic);
    v_method := public.mc_question_acronym(coalesce(nullif(new.method, ''), nullif(new.subtopic, ''), 'GENERAL'));
    v_number := nextval('public.mc_question_code_seq');
    new.question_code := 'QB-' || v_topic || '-' || v_method || '-' || lpad(v_number::text, 5, '0');
  end if;
  new.tags := coalesce(new.tags, '{}');
  return new;
end;
$$;

drop trigger if exists mc_question_bank_assign_code on public.mc_question_bank;
create trigger mc_question_bank_assign_code
before insert on public.mc_question_bank
for each row execute function public.mc_assign_question_code();

comment on column public.mc_question_bank.tags is 'Normalised searchable labels used for Question Bank filtering.';
comment on column public.mc_question_bank.method is 'Solution method or subtopic acronym source used in QB question codes.';
comment on column public.mc_question_bank.parent_question_id is 'Approved source question for a new editable draft revision.';
