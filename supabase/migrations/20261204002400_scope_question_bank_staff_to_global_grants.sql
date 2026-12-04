-- Mathematics Clinic: prevent branch-scoped staff grants from becoming global question-bank access.
-- REVIEW ONLY. Apply only after the branch registry and base question-bank migrations
-- have been reviewed and separately approved for the target environment.

create or replace function public.mc_is_bank_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles r
    where r.user_id = (select auth.uid())
      and r.role in ('director', 'lead', 'admin')
      and r.branch_id is null
  );
$$;

revoke all on function public.mc_is_bank_staff() from public, anon;
grant execute on function public.mc_is_bank_staff() to authenticated;

comment on function public.mc_is_bank_staff() is
  'Authorizes shared/global question-bank staff access only for explicit global Director, Lead, or Admin grants. Branch-scoped grants do not confer access to global question-bank records.';

-- The question bank tables currently have no branch_id column. Therefore branch-
-- scoped staff must not be allowed to manage/read this shared bank until a
-- deliberate branch-aware content model and per-row policies are implemented.
