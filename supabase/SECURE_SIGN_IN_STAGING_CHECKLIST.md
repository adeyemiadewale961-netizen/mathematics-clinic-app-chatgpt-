# Mathematics Clinic secure sign-in staging checklist

Status: implementation source only. This checklist does not authorize deployment, migration, account import, or production configuration.

## Current client implementation

- `src/lib/auth/supabase-client.ts` creates a persistent PKCE Supabase Auth client when the public URL and publishable key are configured.
- `src/lib/auth/clinic-auth.ts` starts Google OAuth, verifies the four-digit Clinic PIN through the server-only `clinic-pin-enroll` Edge Function, loads the account through `clinic-account`, and signs out the Supabase identity.
- The existing Clinic preview gate remains unchanged and is still the app's active login experience.
- Phone-only sign-in, email OTP PIN recovery, and administrator-handled PIN recovery are not implemented.

## Required environment configuration

Set these values only in the intended staging/build environment:

- `VITE_SUPABASE_URL`: the Supabase project URL.
- `VITE_SUPABASE_PUBLISHABLE_KEY`: the project's publishable/anon client key.
- `VITE_SUPABASE_AUTH_REDIRECT_URL`: optional exact OAuth return URL for the installed Android application or approved web callback. If omitted, the browser origin is used.

Never place the Supabase service-role key, database password, Google OAuth client secret, or any private credential in a `VITE_*` variable or in the client bundle.

## Supabase dashboard prerequisites

Before testing Google OAuth in staging:

1. Enable Google as an Auth provider in the staging Supabase project.
2. Configure the Google OAuth client ID and client secret in Supabase Auth provider settings.
3. Add the exact redirect/callback URLs to the Supabase Auth URL allow-list.
4. Configure the Android app's verified deep-link/app-link handling before setting the native redirect URL.
5. Confirm the Google account's email is verified; the current PIN enrollment Edge Function requires a verified Google email.
6. Deploy the required Edge Functions and apply reviewed migrations to staging only, with explicit project-owner approval.

## Safe staging test sequence

1. Use a dedicated test Clinic account, not a real learner or teacher account.
2. Confirm the account exists in `mc_clinic_accounts`, is active, and has an approved legacy identity link for first PIN enrollment.
3. Complete Google OAuth and verify that Google authentication alone does not load a Clinic profile.
4. Enter the correct Clinic ID and PIN; confirm the server enrolls the authenticated identity.
5. Load the account using `clinic-account`; confirm only the linked account is returned.
6. Test a wrong PIN and verify the security lockout and owner alert behavior.
7. Test a mismatched Google identity and verify it creates an `identity_mismatch` alert without incrementing the real owner's PIN lockout counter.
8. Verify owner alert payloads never contain attempted phone/email details.
9. Verify only global Director, Lead, and Admin roles can retrieve the private admin report queue, and that attempted phone numbers are shown only with their verified/unverified status.
10. Sign out and confirm the Supabase Auth session is cleared.

## Release blockers

- The app's main gate is not yet connected to this helper.
- The preview login, preview registration, and preview desks remain available in the app.
- Phone-only authentication needs a server-side design that does not use a four-digit PIN as a Supabase password and does not depend on SMS.
- Email OTP PIN recovery and no-email administrator recovery need implementation and audit tests.
- Real role loading and branch/global role enforcement must be integrated before showing the report queue in the admin UI.
- Review the full migration chain and constraints before any staging migration.
- No production deployment or data import is permitted without separate explicit approval.


## Phone/PIN endpoint hardening added on the development branch

The development branch now includes source for migration
`20261206013000_clinic_auth_request_rate_limits.sql` and request throttling in
`clinic-phone-login` and `clinic-phone-register`.

- Login identifier bucket: 10 attempts per 15 minutes.
- Login network bucket: 60 attempts per 15 minutes when the Edge gateway supplies a client IP.
- Registration identifier bucket: 3 attempts per hour.
- Registration network bucket: 10 attempts per hour when a client IP is available.
- Only HMAC-SHA-256 bucket hashes are stored; raw phone numbers, emails, IP addresses, and PINs are not stored in the rate-limit table.
- Rate-limit database access is private and the RPC is executable only by `service_role`.
- Phone/PIN login resolves only the `phone_pin` identity, not an arbitrary Google-enrolled device identity.

**Deployment order:** review and apply the new migration to a staging project first; only then deploy the two updated Edge Functions. The functions intentionally fail closed if the migration/RPC is unavailable. Do not deploy the updated functions before the migration. After staging verification, separately approve any production migration or deployment.

Deployment record (6 December 2026): migration `20261206013000_clinic_auth_request_rate_limits` has been applied to the live Supabase project. `clinic-phone-login` is active at version 11 and `clinic-phone-register` is active at version 6; both retain `verify_jwt=false`, matching their existing public registration/sign-in design. Live verification confirms the rate-limit table and RPC exist, RLS is enabled, and only `service_role` can execute the RPC. GitHub Actions production build, TypeScript validation, authentication invariants, automated tests, and full validation passed for the corresponding source commit. Real end-to-end registration/login with a test account remains pending.
