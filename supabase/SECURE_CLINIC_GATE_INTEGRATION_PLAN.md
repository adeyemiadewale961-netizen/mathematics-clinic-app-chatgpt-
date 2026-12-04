# Mathematics Clinic secure app-gate integration plan

Status: engineering plan only. No production or staging changes are authorised by this document.

## Current boundary

- The active app gate in `src/components/clinic/app.tsx` still trusts the persisted local Zustand `sessionUserId` and renders the preview gate when it is absent.
- `src/components/clinic/gate.tsx` still accepts preview Clinic ID/phone plus PIN and exposes preview desks. Its Google button is intentionally disabled.
- `src/lib/auth/clinic-auth.ts` contains isolated Google OAuth, server-side PIN enrollment, account lookup, session restoration, and sign-out helpers. It is not connected to the app gate.
- A persisted Supabase Auth session is not enough: `clinic-account` must resolve the current Auth UUID through the server-only `mc_clinic_auth_identities` table before any Clinic access is granted.

## Required gate sequence

1. Rehydrate the app shell without treating local `sessionUserId`, a remembered Clinic ID, a local role, or preview credentials as production authentication.
2. Call `restoreClinicSession()` once at startup and handle loading, signed-out, signed-in, and service-error states explicitly.
3. If signed out, show the approved sign-in entry point. Google OAuth is currently the only implemented production sign-in route.
4. After Google returns, require Clinic ID and PIN verification through `clinic-pin-enroll`. Do not grant access based on Google identity, email, phone, or user-editable metadata alone.
5. If the authenticated identity is not enrolled, show the approved PIN enrollment flow; do not fall back to a local profile match.
6. After enrollment or restoration, fetch the server-verified Clinic account and authoritative role grants. Only an active account may enter the Clinic hub.
7. On sign-out, clear the Supabase Auth session and the app's in-memory/local preview session state. A failure to verify the server session must fail closed.
8. Re-check the server session on app resume and before privileged actions; do not assume that a client-side role remains current indefinitely.

## Account status handling

- `active`: may proceed to role and branch authorization.
- `not_linked`: require the approved Clinic ID + PIN enrollment flow.
- `awaiting_account_review` or `pending_review`: show a review-pending screen; do not enter the hub.
- `suspended` or `archived`: deny access and show an appropriate account-status message.
- Network, Edge Function, or unexpected response errors: show a retryable error; never silently fall back to preview credentials in a production build.

## Authoritative role and branch rules

There are two distinct data concepts and they must not be conflated:

- `mc_clinic_accounts.account_role` identifies the person's Clinic account category (student, teacher, parent, or lead).
- `user_roles` contains separately granted application permissions (director, lead, admin, teacher, student, parent) and optional `branch_id` scope.

The account registry does not include `director` or `admin` as account categories. Therefore, do not infer Director/Admin privileges from `account_role`, display labels, local Zustand state, or Google metadata. Fetch the signed-in user's role rows from a trusted server endpoint or the authenticated user's own RLS-protected role query. Keep branch IDs attached to each grant and enforce them on the server for every privileged operation.

Global security-report access is narrower than simply having a local `lead` label: the report Edge Function requires a Director, Lead, or Admin grant with `branch_id IS NULL`. The current UI's local `lead` check is preview-only and must not become the production authorization check.

Role assignment must continue through the trusted `assign-role` Edge Function and its Director-checked, audited database RPC. Never grant roles by updating client state or writing directly from the browser.

## Integration blockers before wiring the gate

- Server response contract is now defined in `clinic-account`: active account profile plus `role_grants` containing each trusted `user_roles.role` and its `branch_id`. The client requires this array and validates the role names and branch-scope shape.
- Decide how the existing preview-only `Person` model maps to the verified account without copying local balances, PIN digests, or role flags into a trusted session.
- Replace privileged UI checks with server-derived grants, while retaining server-side authorization on every privileged operation.
- Ensure suspended/archived accounts and expired/revoked sessions immediately lose access.
- Build explicit pending-review, not-linked, unavailable, and recovery screens.
- Complete and test PIN recovery and the separately designed no-SMS phone-only authentication before advertising those routes.
- Test Android WebView OAuth return/deep links, session persistence, device revocation, multiple devices, and network-loss behavior in staging.

## Explicitly out of scope

- No migration application, account import, PIN reset, identity linking, Edge Function deployment, app deployment, PR merge, or production data change.
- Do not implement phone number + four-digit PIN as a Supabase password or as proof of phone ownership.
- Do not expose service-role credentials or PIN hashes in the browser.
- Do not enable preview desks or local preview PINs in a production build.


## Role-to-screen integration blocker (reviewed 2026-12-04)

The trusted account endpoint now returns explicit role grants and branch IDs, but the current preview UI model is not yet compatible with that contract:

- The preview client role union currently contains only `student`, `teacher`, `parent`, and `lead`.
- The secure authorization contract also recognises `director` and `admin`, and supports multiple grants with branch scope.
- The preview store persists a local `sessionUserId`, local PIN data, and preview desk identities. These must never be treated as proof of a production identity or permission.
- The current lead/admin screens still check local preview role fields. They must be migrated to a server-backed authorization context before secure sessions can open privileged screens.

Required implementation before replacing the preview gate:

1. Introduce a separate secure session state sourced only from `restoreClinicSession()` and `loadVerifiedClinicAccount()`; do not populate it from persisted preview state.
2. Define an explicit role-to-capability matrix for Director, Lead, branch Admin, Teacher, Student, and Parent. Preserve every `branch_id`; do not collapse branch grants into global roles.
3. Add server-side authorization checks to every privileged mutation and read. Hiding a screen or button is not authorization.
4. Ensure logout clears the Supabase session and all secure in-memory state. A stale local preview session must not restore secure access.
5. Keep preview desks and local PIN login development-only. Production must remain blocked until the secure login lifecycle, registration/review flow, and permission enforcement are fully connected and tested.
6. Add tests proving that a branch-scoped Admin cannot perform global Director actions and cannot access another branch's records.

Do not switch the main app gate or deploy until these requirements are met and validated in staging.

## Repository audit findings (2026-12-04)

The next review confirmed these concrete integration constraints:

- The initial `user_roles` migration permits only the six declared permission names and stores `branch_id` as a nullable UUID. It does not define a foreign key to a branch registry in that migration.
- New Supabase Auth users receive a `user_profiles` row only. The auth-user trigger does not assign a `user_roles` grant. A newly authenticated user can therefore have no permissions until a trusted assignment/provisioning process runs.
- Authenticated users can read their own `user_roles` rows under RLS, but cannot insert, update, or delete role grants. Role changes must remain server-controlled.
- The atomic role-assignment RPC accepts lead, admin, teacher, student, and parent grants. It requires the actor to hold an explicit global Director grant (`role = 'director'` and `branch_id IS NULL`). It does not allow assigning another Director through this RPC.
- The preview `Role` type is limited to student, teacher, parent, and lead. The secure role model must not be forced into that type or reduced to a single role because one user can hold multiple grants and branch scopes.
- `ClinicRoot` currently chooses the hub solely from the persisted preview `sessionUserId`. `AdminScreen` checks the preview person's local `lead` role or `subAdmin` flag. Those checks do not establish secure authorization.
- The registration form currently collects a local preview PIN and permits phone-only registration, while the implemented production enrollment function requires an authenticated Google identity and a server-verified PIN. The two flows are not interchangeable.

### Provisioning and authorization decisions still required

1. Define a trusted first-Director bootstrap procedure for the live project. Do not make the first signed-in user a Director automatically.
2. Define how existing Clinic account records are linked to Supabase Auth identities and how their initial role grants are reviewed and assigned.
3. Define the branch registry and validate every non-null branch grant against it before granting or using branch-scoped permissions.
4. Decide whether global Lead and global Admin grants are allowed and document the exact capability matrix. The current security-report endpoint's global-role check is a feature-specific policy, not a complete app-wide matrix.
5. Audit every privileged Edge Function/RPC and data query for server-side role and branch checks before any corresponding screen is enabled.
6. Keep accounts with no grants blocked with a clear pending-administrator-assignment message; do not invent a default Student grant in the client.

### Validation record

GitHub Actions run [47386092772](https://github.com/adeyemiadewale961-netizen/mathematics-clinic-app-chatgpt-/actions/runs/47386092772), for commit `6603a3fc2cc4bdbb2ab605dd800b6bce0bd88bc6`, completed successfully on 2026-12-04. The production web build (without database migrations), TypeScript check, automated tests, and lint all passed. This validates the repository checks only; it does not validate a live Supabase project, migrations, OAuth provider configuration, Android deep links, or production authorization.

## First Director bootstrap procedure (2026-12-04)

A separate owner-operated staging runbook now documents the bootstrap gap and a one-time controlled procedure:

- See `supabase/FIRST_DIRECTOR_BOOTSTRAP_RUNBOOK.md`.
- The procedure requires independent owner verification, an existing confirmed Google Auth identity, an active matching legacy Clinic account, and a matching registered email.
- It creates the initial verified legacy identity link, global Director grant, and both audit records atomically.
- It is not a migration, public endpoint, app feature, or automatic first-user promotion.
- The runbook is documentation only and has not been executed. It does not authorize staging or production changes.
- The normal app gate still requires the Director to complete the usual Google + Clinic ID + PIN enrollment. The bootstrap link is not a login bypass.
- Existing projects with a Director must not use the first-Director bootstrap. Director succession/replacement needs a separate audited owner-approved process.

The SQL bootstrap assumes the listed migrations and legacy account table already exist in staging. It is not safe to run before reviewing and applying those migrations with explicit staging approval. Production use requires separate owner approval after staging validation.

## Branch registry foundation (2026-12-04)

A review-only migration now defines the canonical branch registry:

- Migration: `supabase/migrations/20261204002200_clinic_branch_registry.sql`.
- `mc_branches` stores a stable UUID, unique normalized branch code, name, active/archived status, creator, and timestamps.
- `user_roles.branch_id` receives a foreign key to `mc_branches.id`. This prevents new branch-scoped grants from pointing to nonexistent branches.
- Branch records are readable only by a global Director or a user with a role grant for that exact branch. Authenticated clients receive no direct write permission.
- Branch creation is represented by a service-role-only database function which independently checks for a global Director grant and writes a branch audit record in the same transaction.
- No branch-creation Edge Function or UI has been connected yet. Do not expose the database function directly to the client or put a service-role key in the app.

### Pre-application checks

1. Confirm there is no existing branch registry under another table name and no existing application dependency on a different branch identifier.
2. Inspect every existing non-null `user_roles.branch_id`. Reconcile any value that does not correspond to a real branch before adding the foreign key. The migration is expected to fail rather than silently discard or reinterpret invalid IDs.
3. Confirm the base role migration (including `set_updated_at()`) and role audit migration are in the reviewed migration chain.
4. Apply to staging only after separate owner approval; do not apply to production without a separate approval.

### Required isolation tests before enabling branch-admin screens

- A user with a grant for Branch A can read Branch A but cannot read Branch B.
- A user with grants for Branch A and Branch B can read only those two branches.
- A global Director can read all registered branches.
- A global Lead/Admin grant does not implicitly grant branch membership.
- A Branch A Admin cannot create branches, change role grants, or call Director-only actions.
- A user with no branch grant cannot read any branch.
- Archived branches remain visible to their authorized members for historical records, but new operational writes must be rejected by the relevant server functions.
- A grant with an unknown branch UUID is rejected by the foreign key.
- Branch creation and its audit event either both succeed or both roll back.

The migration creates referential integrity and branch-directory read isolation only. It does **not** yet provide branch-scoped access policies for every business table, operational write authorization, branch archiving endpoint, branch reassignment workflow, or a full capability matrix. Those must be implemented and tested before branch Admin screens are enabled.



### Active-branch role assignment guard (2026-12-04)

A follow-on review-only migration now replaces the role-assignment RPC after the branch registry:

- Migration: `supabase/migrations/20261204002300_reject_archived_branch_role_assignments.sql`.
- A branch-scoped role assignment is accepted only when the referenced branch exists and has `status = 'active'`.
- A missing branch is rejected explicitly; the branch foreign key remains a second integrity guard.
- An archived branch cannot receive new Lead, Admin, Teacher, Student, or Parent grants.
- Global grants (`branch_id IS NULL`) continue through the existing explicit global-Director authorization path.
- The RPC still writes the role grant and its audit event atomically, and remains executable only by `service_role`.
- The trusted `assign-role` Edge Function must continue deriving the actor UUID from the verified JWT; it must never accept an actor identity supplied by the browser as proof of authority.

Preflight query before applying the branch registry and assignment guard to staging:

```sql
select
  count(*) filter (where branch_id is not null) as existing_branch_grants,
  count(*) filter (
    where branch_id is not null
      and not exists (
        select 1 from public.mc_branches b where b.id = user_roles.branch_id
      )
  ) as grants_without_registered_branch
from public.user_roles;
```

Run this only after the branch registry table exists, and inspect all non-null branch IDs individually before applying the foreign key. Any missing registry match must be reconciled by an owner-approved mapping; do not invent branches or rewrite grants automatically.

This migration is source code only. It has not been applied to staging or production. It does not yet revoke existing grants when a branch is archived, and it does not replace the need for operational server-side checks that reject writes against archived branches.


## Branch-scope enforcement: shared question bank (2026-12-04)

A focused authorization gap was found in the original question-bank migration: `mc_is_bank_staff()` treated any Director, Lead, or Admin grant as staff access, without checking `branch_id`. That meant a branch-scoped Admin could receive access to the shared question bank even though the question-bank tables do not contain a branch identifier.

A follow-on review-only migration now closes that global-access path:

- Migration: `supabase/migrations/20261204002400_scope_question_bank_staff_to_global_grants.sql`.
- Shared question-bank staff access now requires an explicit global grant (`branch_id IS NULL`) for Director, Lead, or Admin.
- A branch-scoped Admin/Lead no longer receives access to the shared bank through this helper.
- This is intentionally fail-closed: branch staff need a separately designed branch-aware question-bank schema and row-level policies before they can manage branch-specific questions.
- The helper remains callable by authenticated users for RLS evaluation; it does not grant table access by itself.
- This migration has not been applied to any Supabase environment.

This closes one confirmed cross-branch/global privilege path, not the entire branch isolation project. The remaining work is to audit every security-definer helper, RLS policy, Edge Function, RPC, and data query for role checks that omit branch scope. In particular, wallet, points, practice, calls, reports, and account administration must be reviewed individually. Never assume that changing this question-bank helper secures those other domains.
