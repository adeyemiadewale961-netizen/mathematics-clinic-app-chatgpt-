# Mathematics Clinic — first Director bootstrap runbook

Status: **reviewed operational procedure; not executed**. This file is not a migration and does not authorize a database change.

## Why a one-time bootstrap is necessary

The normal role-assignment function requires an existing global Director. It intentionally cannot create a Director grant. The ordinary identity-link function also requires an existing global Director. Therefore, a brand-new project needs one carefully controlled first-Director bootstrap performed by the project owner through the Supabase SQL Editor (or an equivalently protected database-owner session).

Never solve this by making the first person who signs in a Director, by trusting Google metadata, by adding a public setup endpoint, or by putting the service-role key in the app.

## Preconditions — all must be true

1. The owner has independently identified the intended first Director and verified their authority outside the app.
2. The intended person's Google identity already exists in the correct Supabase Auth project and has a confirmed email. The designated Director email supplied by the owner is **adeyemiadewale961@gmail.com**; the verified Supabase Auth email and active Clinic account email must both match it. This email is an identity selector, not proof of authority by itself.
3. The matching legacy Clinic account exists in `mc_clinic_accounts`, is active, and its registered email exactly matches the confirmed Supabase Auth email (case-insensitive).
4. The owner has independently checked the Clinic ID against the authoritative register.
5. The role, audit, and identity-link migrations have been reviewed and applied to a **staging** project with explicit approval. Required tables: `user_roles`, `role_audit_log`, `mc_clinic_identity_links`, and `mc_clinic_identity_link_audit`.
6. The owner has verified the project URL and database environment before running anything. Do not run this against production until the staging procedure has been tested and the owner separately approves production use.

## One-time staging SQL

Replace both clearly marked values with the verified values. First run the preflight query below separately and inspect its result. Then review and run the complete `DO` block once using a database-owner session. PostgreSQL executes the block atomically: any raised exception rolls back the block; successful execution commits it. **The block is not interactive and does not pause for review before commit**, so do not run it until the preflight and every value have been independently checked. It intentionally fails if any precondition is false, if a global Director already exists, or if the identity is already linked.

Preflight query (replace the values, run separately, and verify exactly one active account and one confirmed Auth user with matching emails; also verify that there is no existing global Director or conflicting identity link):

```sql
select
  u.id as auth_user_id,
  u.email as auth_email,
  u.email_confirmed_at,
  a.clinic_id,
  a.email as clinic_email,
  a.account_status,
  exists (select 1 from public.user_roles r where r.role = 'director' and r.branch_id is null) as global_director_exists,
  exists (select 1 from public.mc_clinic_identity_links l where l.clinic_id = 'REPLACE-WITH-VERIFIED-CLINIC-ID' or l.user_id = 'REPLACE-WITH-VERIFIED-AUTH-USER-UUID'::uuid) as identity_link_conflict
from auth.users u
join public.mc_clinic_accounts a on lower(a.email) = lower(u.email)
where u.id = 'REPLACE-WITH-VERIFIED-AUTH-USER-UUID'::uuid
  and a.clinic_id = 'REPLACE-WITH-VERIFIED-CLINIC-ID'
  and a.account_status = 'active';
```

The preflight must return exactly one row, with a confirmed email, matching account email, `global_director_exists = false`, and `identity_link_conflict = false`. Stop if it returns zero or multiple rows or any other value.

```sql
do $bootstrap$
declare
  -- REQUIRED: replace with the verified Supabase Auth UUID and Clinic ID.
  v_first_director_user_id uuid := 'REPLACE-WITH-VERIFIED-AUTH-USER-UUID';
  v_clinic_id text := 'REPLACE-WITH-VERIFIED-CLINIC-ID';
  v_auth_email text;
  v_account_email text;
begin
  -- Serialize competing bootstrap attempts.
  perform pg_advisory_xact_lock(
    hashtextextended('mathematics-clinic-first-director-bootstrap', 0)
  );

  if v_clinic_id !~ '^(MCS|MCT|MCP|MCA)[0-9]{2,8}$' then
    raise exception 'Clinic ID format is invalid; no changes made';
  end if;

  select lower(u.email)
    into v_auth_email
  from auth.users u
  where u.id = v_first_director_user_id
    and u.email_confirmed_at is not null;

  if v_auth_email is null then
    raise exception 'Target Auth user is missing or email is not confirmed; no changes made';
  end if;

  select lower(a.email)
    into v_account_email
  from public.mc_clinic_accounts a
  where a.clinic_id = v_clinic_id
    and a.account_status = 'active';

  if v_account_email is null or v_account_email <> v_auth_email then
    raise exception 'No active matching Clinic account with the same verified email; no changes made';
  end if;

  if exists (
    select 1 from public.user_roles
    where role = 'director' and branch_id is null
  ) then
    raise exception 'A global Director already exists; bootstrap is closed';
  end if;

  if exists (
    select 1 from public.mc_clinic_identity_links
    where clinic_id = v_clinic_id or user_id = v_first_director_user_id
  ) then
    raise exception 'Clinic ID or Auth user is already linked; manual review required';
  end if;

  -- Establish the verified legacy identity link required for first PIN setup.
  insert into public.mc_clinic_identity_links (clinic_id, user_id, linked_by)
  values (v_clinic_id, v_first_director_user_id, v_first_director_user_id);

  insert into public.mc_clinic_identity_link_audit
    (clinic_id, user_id, actor_user_id, action)
  values
    (v_clinic_id, v_first_director_user_id, v_first_director_user_id, 'linked');

  -- Create exactly one global Director grant and its audit event.
  insert into public.user_roles (user_id, role, branch_id, assigned_by)
  values (v_first_director_user_id, 'director', null, v_first_director_user_id);

  insert into public.role_audit_log
    (actor_user_id, target_user_id, action, details)
  values (
    v_first_director_user_id,
    v_first_director_user_id,
    'role_assigned',
    jsonb_build_object(
      'role', 'director',
      'branch_id', null,
      'bootstrap_method', 'owner_verified_one_time_staging_runbook',
      'clinic_id', v_clinic_id
    )
  );
end;
$bootstrap$;

-- After the DO block succeeds, verify the resulting records in a separate query.
select ur.user_id, ur.role, ur.branch_id, ur.assigned_by, ur.created_at
from public.user_roles ur
where ur.role = 'director' and ur.branch_id is null;

select clinic_id, user_id, linked_by, linked_at
from public.mc_clinic_identity_links
where clinic_id = 'REPLACE-WITH-VERIFIED-CLINIC-ID';
```

**Important:** Replace every placeholder consistently in both the preflight and bootstrap block. The post-bootstrap queries are verification only; the bootstrap has already committed if it succeeded. If the post-check does not match the verified person, stop all access and escalate for an owner-approved, audited correction. Do not attempt to edit or delete immutable identity audit records.

## After bootstrap

1. The Director signs in through Google OAuth.
2. The Director completes the normal Clinic ID + PIN enrollment. The bootstrap link authorizes first PIN setup; it does not bypass PIN verification at the app gate.
3. The `clinic-account` endpoint must return the active account and the explicit global Director grant.
4. Test sign-out, session restoration, and denied access from a second unlinked account.
5. Use the normal audited `assign-role` Edge Function for all subsequent Lead, Admin, Teacher, Student, and Parent grants. Do not grant another Director through that endpoint.
6. Record the owner approval and execution evidence in the deployment/change log without storing passwords, PINs, or private keys.

## Important limitations and safeguards

- This is a one-time bootstrap pattern, not a reusable public endpoint or app screen.
- The SQL checks the owner-designated email, matching verified Auth and active Clinic account emails, and active account status, but the owner's independent identity/authority check remains essential. Matching an email alone never grants Director authority.
- The normal role-assignment RPC deliberately does not assign Director. Any future Director succession/replacement process needs its own explicit, audited, owner-approved procedure.
- No branch registry or branch foreign key is defined by the current initial role migration. Do not issue branch-scoped grants until a trusted branch registry and server-side branch validation are implemented.
- This runbook does not create branches, import accounts, reset PINs, deploy Edge Functions, apply migrations, or change production data.
- Do not use this bootstrap procedure to repair an existing project that already has a Director. Stop and investigate instead.
