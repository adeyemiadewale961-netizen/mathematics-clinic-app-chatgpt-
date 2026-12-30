-- Persist Director-managed audio/video calling permissions and direct recipients.
alter table public.mc_app_settings
  add column if not exists call_customer_care_enabled boolean not null default true,
  add column if not exists call_admin_to_admin_enabled boolean not null default true,
  add column if not exists call_admin_to_global_director_enabled boolean not null default true,
  add column if not exists call_parent_to_parent_enabled boolean not null default false,
  add column if not exists call_teacher_to_teacher_enabled boolean not null default false,
  add column if not exists call_student_to_student_enabled boolean not null default false,
  add column if not exists call_parent_to_student_enabled boolean not null default false,
  add column if not exists call_parent_to_teacher_enabled boolean not null default false,
  add column if not exists call_teacher_to_student_enabled boolean not null default false;

alter table public.care_live_calls
  add column if not exists callee_user_id uuid references auth.users(id) on delete set null;

create index if not exists care_live_calls_callee_idx
  on public.care_live_calls(callee_user_id, created_at desc);

update public.mc_app_settings
set counselor_calls_enabled = true,
    counselor_calls_provider_ready = true,
    call_customer_care_enabled = true,
    call_admin_to_admin_enabled = true,
    call_admin_to_global_director_enabled = true,
    call_parent_to_parent_enabled = false,
    call_teacher_to_teacher_enabled = false,
    call_student_to_student_enabled = false,
    call_parent_to_student_enabled = false,
    call_parent_to_teacher_enabled = false,
    call_teacher_to_student_enabled = false,
    updated_at = now()
where id = true;
