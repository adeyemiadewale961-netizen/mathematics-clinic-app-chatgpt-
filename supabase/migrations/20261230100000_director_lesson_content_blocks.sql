alter table public.mc_lesson_units
  add column if not exists content_blocks jsonb not null default '[]'::jsonb;

alter table public.mc_lesson_units
  drop constraint if exists mc_lesson_units_content_blocks_array_check;

alter table public.mc_lesson_units
  add constraint mc_lesson_units_content_blocks_array_check
  check (jsonb_typeof(content_blocks) = 'array');

comment on column public.mc_lesson_units.content_blocks is
  'Ordered Director lesson content blocks. Voice blocks store private Google Drive asset identifiers; text blocks store lesson notes.';
