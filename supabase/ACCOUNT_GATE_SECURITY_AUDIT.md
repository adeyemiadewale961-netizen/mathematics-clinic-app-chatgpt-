# Account gate security audit

Audit date: 4 Dec 2026
Branch: `supabase-only-no-grok-no-vercel`

## Executive finding

**The current Clinic login screen is a local demonstration gate, not production authentication.** It must not be treated as proof of identity and must not be connected directly to server-owned practice, wallets, payments, competition entries, staff permissions, or personal records.

This audit is source inspection only. No user data was read or changed. No migration was applied and no function was deployed.

## Findings verified in source

### 1. The app root trusts the local Zustand session

File: `src/components/clinic/app.tsx`

- `ClinicRoot` waits for local Zustand persistence to rehydrate.
- `ClinicApp` reads `sessionUserId` from the local store.
- If that local value exists, it renders the app.
- It does not require a verified Supabase Auth user or a Director-approved Clinic identity link.

Impact: a local device session is not a verified account identity. Server APIs must independently verify Supabase Auth and the Clinic link, and the app root must not claim that local login is secure cloud authentication.

### 2. Google and Facebook buttons are not real provider sign-in

File: `src/components/clinic/gate.tsx`

- The buttons set a local `whose` state.
- The “My phone” action calls `enterDesk("MCS 01")`.
- No OAuth provider flow is started from these buttons.
- The Facebook button follows the same demonstration interaction.

Impact: the current UI can look like a provider sign-in while only entering a local seeded desk. Replace these controls with real configured provider authentication only as part of the approved account migration.

### 3. PIN reset is a local demonstration, not email verification

File: `src/components/clinic/gate.tsx`

- The “Send code to email” button generates a random code in the browser.
- It stores that code in component state and displays it on screen as “Demo inbox code”.
- The submitted code is checked locally before calling the local store's PIN reset action.
- No email is sent and no server-side one-time token is verified.

Impact: this is not a secure recovery flow. Do not use it to recover a production account or to establish identity. A real recovery flow must send a short-lived, single-use code/link through a trusted provider or verified email service, enforce server-side rate limits, and audit recovery.

### 4. Public preview desk credentials are visible in the login UI

File: `src/components/clinic/gate.tsx`

The screen contains four seeded preview desk IDs and PINs and provides buttons that call `enterDesk` directly.

Impact: these are demonstration credentials and must never be treated as real account credentials or included in a production release. Before enabling public production access, remove the preview desk panel from production builds and retain it only in an explicit development/demo mode. Do not simply hide it with CSS.

### 5. The local PIN digest is not suitable as a cloud credential

File: `src/lib/clinic/cloud.ts`

The existing digest is SHA-256 of `mats|<four-digit-pin>`. It has a small search space and no password-hardening work factor.

Impact: never import this digest as a Supabase password or modern PIN credential. Require a controlled credential re-enrolment and server-side Argon2id (or a carefully reviewed supported alternative), with throttling and lockout.

### 6. Registration and Clinic ID creation are local-device operations

Files: `src/components/clinic/gate.tsx`, `src/lib/clinic/store.ts`, `src/lib/clinic/cloud.ts`

- Registration calls the local store.
- The next Clinic ID is calculated from the records available on that device.
- Two devices can therefore have incomplete rosters or generate conflicting IDs.
- The account register is not yet centrally synchronized.

Impact: registration must not be used to create trusted central identities until the server-side registration and unique-ID allocation process is ready.

## What is already prepared

- Private central Clinic account registry and audited identity-link foundation.
- Server-side Clinic account lookup for the authenticated user.
- Director-only link enforcement requiring an existing active Clinic account.
- Secure server practice endpoint that checks the verified Auth identity and active student link.
- Practice and account migration plans.

All of these are source changes only. They are not production-ready until the required migrations and functions are reviewed, applied/deployed with owner approval, and tested against approved account records.

## Safe order of work

1. Confirm the intended user experience: Google as the verified identity, with the four-digit Clinic PIN as an additional app lock; or Clinic ID + PIN as a full sign-in method. Do not assume one is interchangeable with the other.
2. Build the real provider sign-in and server-verified PIN step without deleting the local register.
3. Build real email recovery with server-side one-time codes, expiry, attempt limits, and audit.
4. Remove preview desk entry from production builds; preserve it only in explicit development/demo builds.
5. Reconcile the authoritative legacy Clinic register and import only a Director-approved roster.
6. Enrol new server-side PIN credentials; do not reuse the old SHA-256 digest.
7. Have the global Director link verified Supabase Auth UUIDs to approved active Clinic IDs.
8. Switch the app root to verified Supabase Auth + active Clinic identity only after all prior steps pass.
9. Connect server-owned practice, then separately migrate wallets, points, competition standings, and payments after their own audits.

## Release gate

**Do not release the current local demonstration gate as secure production authentication.** The provider buttons, local PIN reset, preview desk credentials, local register, and local session are all known limitations. Keep the current local data intact during development. No production migration, account import, deployment, login switch, or PR merge is authorized by this audit.
