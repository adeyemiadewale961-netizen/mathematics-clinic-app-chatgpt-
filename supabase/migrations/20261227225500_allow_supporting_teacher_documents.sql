alter table public.mc_teacher_application_documents
  drop constraint if exists mc_teacher_application_documents_document_type_check;
alter table public.mc_teacher_application_documents
  add constraint mc_teacher_application_documents_document_type_check
  check (document_type = any(array['cv','qualification','identity','reference','sample_lesson','supporting','other']));
