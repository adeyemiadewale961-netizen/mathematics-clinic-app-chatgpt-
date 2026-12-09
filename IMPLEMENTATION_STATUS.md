# Mathematics Clinic — implementation status

This is an interim source review package, not a production-ready or fully corrected release.

## Changes made in this review

- Association access is now separated by learner role:
  - Students: Student Association and Student–Teacher Association.
  - Parents: Parent Association and Parent–Teacher Association.
  - Teachers: Teacher Association, Student–Teacher Association, and Parent–Teacher Association.
  - Lead and accounts explicitly marked as sub-admins retain staff access.
- The association screen checks access even when opened directly, and the store refuses unauthorized association posts.
- Added the missing Student Association entry.
- The chat composer now places the voice-recording control beside the message field and Send button.
- Voice notes support tap-to-start/stop and press-and-hold recording, with a 60-second recording limit.
- Removed the old playback-speed/pitch manipulation. It was not a genuine voice changer and must not be mistaken for voice anonymisation.
- Home banner slides now remain visible for 5–6 seconds, and the admin duration control reflects that range.
- Removed hard-coded staff personal names from the staff screen; it shows responsibility areas instead.

## Important features that are still not implemented as production services

- Real-time student-to-admin calls, call assignment/ringing, admin-to-admin calling, and call waiting media.
- Call recording, automatic storage in Google Drive, controlled playback, and the 100-coin recording retrieval workflow.
- A genuine automatic voice transformation/anonymisation pipeline for live calls and/or recordings.
- Server-enforced admin identity privacy, role permissions, and secure multi-branch sub-admin access.
- A complete authenticated Supabase PostgreSQL backend and verified Supabase PostgreSQL security rules.

The supplied source archive contains no database access policies file. Therefore the existing deployed rules cannot be assessed from this archive; no claim is made here that they are open or secure. The app's Supabase setting is off by default, and the current project is primarily local-device/Zustand state with a limited optional profile-sync path. The separate Android `google-services` file has not been inserted into the web source or treated as a substitute for Supabase web configuration and security rules.

## Verification performed

- TypeScript/TSX syntax transpilation: 63 source files checked, no syntax diagnostics.
- Existing plain Node script tests: 189 passed, 8 failed. The 8 failures are in the supplied Grok PWA metadata-injection tests, which currently return the fixed Mathematics Clinic title/image metadata instead of the generic fixture values expected by those tests.
- Full TypeScript typecheck and production build were not completed. Dependency installation could not finish because the package registry was unreachable (`EAI_AGAIN` while fetching npm packages). The partially installed `node_modules` directory is intentionally excluded from this ZIP.
- No live browser verification or Android/APPMINT packaging test has been completed.

Do not deploy this interim package or treat it as the finished calling/recording system. The remaining integrations require a secured backend and service configuration, followed by build and device testing.

## Backend migration update (3 Dec 2026)

- Reviewed the actual database access policies supplied by the project owner: `allow read, write: if true` made every document publicly readable and writable.
- The previous Firebase update added a fail-closed Firestore rules baseline; those Firebase-only files have now been removed as part of the Supabase migration.
- Disabled the app's direct unauthenticated Supabase PostgreSQL REST profile write. The old implementation used only a public API key and client-controlled profile, role, score, and coin fields; it is not safe to re-enable with open client rules.
- Updated the admin screen to clearly state that legacy Supabase profile sync is paused pending verified identity and server-side authorization.
- The new rules have NOT been published to the user's Supabase project from this workspace. The owner must publish them in Supabase Console, or have an authorized developer do so.

## Updated verification

- `npm test`: 189 passed, 8 failed (the same pre-existing Grok PWA metadata-injection tests; no failures were reported in the Supabase-related changes).
- `npm run typecheck`: could not run because the partial `node_modules` installation is missing `@types/node` and `vite/client` type definitions.
- Production build and live Supabase Emulator tests remain unverified.

## PWA metadata correction (2 Dec 2026)

- Corrected Open Graph title selection so a page's own HTML `<title>` is used for its share preview; the configured site title remains the app-name fallback when a page has no title.
- Kept the app's installed/home-screen name separate from the page-specific share title.
- Isolated PWA helper tests from the workspace's real `src/lib/og/site.json` and `public/og.jpg`, so generic fixture tests no longer accidentally inherit Mathematics Clinic's real branding assets.
- Verification: `node --test scripts/grok-pwa-plugin.test.mjs` now passes **49/49** (previously 41/49).
- Broader verification: the script-test portion of `npm test` passes **197/197**. The TypeScript test portion cannot fully run because this workspace has no complete dependency installation (`@tanstack/react-start` and `jose` are missing). `npm run typecheck` and production build are therefore not verified.

## Payment configuration and live-readiness (not yet implemented)

The owner requires a secondary OPay bank-transfer option to remain available until Paystack is configured, and a Director-only protected admin section where Paystack credentials can be pasted later. This package does **not** yet implement that payment flow or protected credential management. The current learner payment screen explicitly describes card/transfer/USSD as Paystack placeholders. Do not advertise payments as live or accept real payments through this build.

Before implementing this safely, add an authenticated server-side payment-settings endpoint and server-side secret storage; enforce Director-only authorization on the server (not only by hiding the screen); integrate Paystack verification/webhooks and transaction-ledger updates; and implement the OPay fallback transfer instructions plus a verified/manual or automated reconciliation process. Never put a Paystack secret key in browser storage, app state, Android assets, or the client bundle.

The app is **not production-ready**. Supabase cloud sync remains paused until the PostgreSQL connection, application schema, and access policies are configured and tested. Paystack, OPay fallback, live calling, call recording/Drive storage, voice anonymisation, and the requested scheduled/offline Notification Table and rankings still need implementation and testing.

## Additional owner requirements still pending

- Per-link sharing previews that consistently include the Mathematics Clinic logo plus content-specific artwork/details for competition, lesson, and practice links. The current PWA metadata correction does not yet implement a dynamic image-generation/preview service per content type.
- Offline Notification Table: cached level-specific question sets, idle-only automatic pop-ups (not during lessons/calls/competitions), five random questions, level-specific timers, and automatic timeout.
- Shared scheduled Notification Table event: common start for eligible participants, advance notification one minute before, and state/national rankings by correctness and speed. Background notifications depend on device permissions/connectivity; live rankings require server synchronization.
- Secure server-backed identity, roles, branch permissions, competition state, scoring and rankings remain required before these features can be relied on across devices.


## 2026-12-02 — payment safety correction

- Disabled the Coin Desk Card, Bank transfer, and USSD purchase buttons until a real verified payment backend exists.
- Removed the client-side behavior that credited 20 coins for Card/USSD without a confirmed transaction.
- Replaced misleading Paystack-ready wording with a clear notice that online payments are not enabled.
- Updated assignment payment notices to state that real-money payments are not enabled.
- Recorded the owner's OPay secondary account details in `PAYMENT_CONFIGURATION_REQUIREMENTS.md` as requirements only; they are not yet exposed as an in-app payment destination and must not be used for automatic coin credit.
- This correction does not implement Paystack, OPay reconciliation, Director credential management, or production payment security.

## Owner-confirmed storage architecture update (2 Dec 2026)

The owner confirmed the intended separation: Supabase is for approved/converted Question Bank records only; Google Drive is for profile pictures and all other images, documents, audio, video, and media. The Director/authorized admin configures the Drive upload service in the app. Private Google credentials must never be stored in the client app or source code. The owner intends to remain within Supabase's free tier and does not authorize attaching a Mastercard just to enable Supabase.

- Updated the Director admin labels and guidance to reflect this storage split and removed the misleading "Sync this record" profile-sync action.
- Added `STORAGE_ARCHITECTURE.md` documenting the agreed design and implementation gates.
- Important: this is an architecture/UI clarification, not a completed cloud integration. Approved Question Bank records are still local app state and are not yet written to Supabase PostgreSQL. The existing Drive vault/send helper is partial and does not yet prove that all file types are uploaded securely. The fail-closed database access policies remain in place until authenticated, restricted writes are implemented.

## Director's three-Drive configuration (2 Dec 2026)

Recorded in `STORAGE_ARCHITECTURE.md`: priority 1 folder `1qCU_WnVR1rwoZ5kbgLqGH8fjcSZuo79G` (reported 15 GB); priority 2 folder `1H90uzLrjlkeIKAw03Z8rhq43PyUboYe_` (reported 15 GB); priority 3 folder `1mdoBEW-G-EJZEo9UY9RLHYmANI-ZlIZx` (reported 5 GB). These are folder IDs, not authorization. Multi-account OAuth, actual quota retrieval, routing, threshold alerts, migration, and no-delete safeguards remain unimplemented. Alert threshold is not yet specified.

## Work requested: items 1–6

Current source review confirms: dependency manifests are present, but dependencies are not installed and full build/typecheck are unverified; Supabase has a fail-closed rules file but it has not been published and authenticated backend access is unfinished; Paystack and OPay are not live; Drive has only a partial endpoint-based vault; production push/SMS is unverified; calling/recording/voice anonymisation are unfinished. No credentials or cloud account connections have been activated from this workspace. Do not represent these as completed or production-ready.

## Calling source update (2026-12-02)

A first real-time audio-class implementation is now present in source: WebRTC microphone tracks, remote audio playback, mute/unmute, participant roster, cleanup, authenticated signaling API, and a PostgreSQL migration. The signaling route deliberately refuses use unless real Better Auth authentication is configured, and the production relay requires a shared persistent PostgreSQL database. Public STUN is only a fallback; a TURN provider is still needed for reliable mobile-network coverage. Customer Care private queue/billing, call recording/consent/Drive upload, 100-coin retrieval, and voice anonymisation are not implemented. See `CALLING_IMPLEMENTATION.md` for deployment gates and exact boundaries.

## Customer Care queue source update (2026-12-02)

Added a persistent Customer Care call-request queue: signed-in users can request a call, see their queue state, and cancel while still waiting. Staff queue visibility and assignment/completion actions are server-side gated by the `CARE_STAFF_USER_IDS` environment allowlist (comma-separated Better Auth user IDs). Added migration `0003_customer_care_queue.sql` and `/api/care-calls`; the Customer Care screen now submits and tracks a queue request rather than opening the shared audio-class room. Waiting does not deduct coins.

This is queue management, not a completed private voice call. Staff assignment does not yet establish a private WebRTC room, and no coins are charged or credited by this update. The agreed 10-coins-per-minute billing must be implemented atomically against the authoritative server-side wallet before live paid calls are enabled. Staff IDs must be configured server-side; no staff access is granted by the browser. Build/typecheck and live database testing remain outstanding.

## Customer Care staff dashboard update — 2026-12-02

- Added a staff-only queue dashboard to the Customer Care screen.
- Dashboard visibility is derived from the authenticated `/api/care-calls` response; staff authorization remains server-side through `CARE_STAFF_USER_IDS`.
- Staff can view active queued/assigned requests, accept a waiting request, and complete a request assigned to their own account.
- Queue refresh interval: 8 seconds.
- Existing script suite: 197/197 passed after this UI update.
- Full TypeScript check and production build remain unverified because `node_modules` is not present in this workspace.
- Deployment still requires `CARE_STAFF_USER_IDS` server configuration and applying migration `0003_customer_care_queue.sql`.
- Accepting a request does not yet connect the private WebRTC call, initiate coin metering/deduction, or create a recording. These remain unimplemented and must be completed before live customer-care calling is advertised.


## Customer Care private audio connection update — 2026-12-02

Implemented in source: private WebRTC room IDs derived from queue request UUIDs; server-side authorization of both the assigned learner and assigned staff member on RTC join and signal endpoints; learner join control after acceptance; staff open-call control from the dashboard; use of internet audio only. Added unit tests for private room ID generation/parsing.

Not yet production-ready: no live minute billing or coin deduction; no immediate server-pushed teardown of an already-connected peer call when a request is completed; no TURN service provisioning; no real-device call verification; no call recording or anonymisation. Waiting does not deduct coins, and queue entry is not blocked by a client-side coin check.

## Direct Customer Care dial correction (2026-12-02)
- Replaced learner-facing queue/request controls with direct dial: create ringing call immediately, show wait state and approved counselling/motivational video, staff answers/declines, then both parties auto-enter the private WebRTC room.
- Added `care_live_calls` migration and `/api/care-live` authenticated API; staff allowlist remains server-only.
- RTC room authorization now requires an answered direct call and restricts access to caller + answering staff.
- Staff dashboard polls incoming calls every 2 seconds and offers silence/answer/decline. This is foreground polling, not background push. Background/closed-app ringing still requires FCM/Web Push setup and credentials.
- Waiting video is muted for browser autoplay compatibility. Spoken waiting prompt, robust ringtone, production TURN, coin billing, recording/consent and Drive recording are not yet production complete.

## Customer Care call controls and recording update (2026-12-02)
- Added WhatsApp-style red reject and green answer controls; both support tap and swipe-up activation.
- Active-call controls include microphone mute/unmute and end call.
- Added optional mixed-audio MediaRecorder capture and local download; student recording rate is displayed as 1 coin/second and staff recording as free.
- **Student recording coin deduction is not active.** The project currently has client-side clinic coin state, not a verified authoritative server wallet/ledger API. Do not enable paid recording in production until atomic server-side debiting is implemented.
- Recordings currently download locally; Google Drive upload/retrieval and server retention are not implemented.
- Consent warning is shown before recording; a production consent handshake/recording indicator on both devices still needs completion.
- Validation: 197 script tests pass. The TypeScript-focused test group cannot fully run because dependencies including `@tanstack/react-start` and `jose` are not installed. Full typecheck/build and real-device testing remain outstanding.


## Supabase migration update (3 Dec 2026)

- Removed the inactive Firebase configuration form and Firebase profile-sync placeholder from the app UI.
- Updated the server-only PostgreSQL adapter and Better Auth documentation to target Supabase PostgreSQL through `DATABASE_URL`; PGLite remains the local preview fallback.
- Added `.env.supabase.example` with the owner's public Project URL and placeholders for the publishable key and private database connection string. No secret credentials are included.
- Updated the storage architecture: Supabase PostgreSQL for structured data; Google Drive remains the media store.
- This does not complete the production backend. The Supabase database connection string is not configured here, Question Bank sync and application data schemas are not yet implemented, and authorization/RLS policies still require design and testing.


## Customer Care direct-dial correction and Supabase cutover (2026-12-04)

This section supersedes the historical queue notes above. The owner confirmed
that learners must **call directly from the Customer Care menu**. A learner
must never submit a request or enter a waiting queue.

- The learner taps **Call Customer Care** and the app immediately creates a
  ringing call. The staff dashboard receives the incoming ring and can answer
  or decline. Either participant can end the call.
- The app's obsolete `/api/care-calls` request-queue route and
  `supabase/functions/care-calls` queue function have been removed.
- The client now invokes `supabase/functions/care-live` for direct call
  creation, staff ringing, answering, declining, ending, and call-state polling.
- The new `care-live` Edge Function verifies the Supabase access token and
  uses the server-only `CARE_STAFF_USER_IDS` allowlist for staff actions.
- Added a Supabase schema migration for `care_live_calls`,
  `rtc_room_members`, and `rtc_signals`, with RLS enabled and browser-role
  table privileges revoked. The separate RLS hardening migration no longer
  refers to the obsolete request queue.
- The historical `migrations/0003_customer_care_queue.sql` file is retained
  for migration-history/data-preservation reasons only. It is not an active
  workflow. No live database table has been dropped or changed.

Not yet complete: the direct-call and RTC Edge Functions have not been deployed
or tested against a staging Supabase project; no live Supabase migration has
been applied; background push ringing, TURN provisioning,
connected-minute billing, recording, and production device tests remain
outstanding. The Vercel/Nitro runtime must remain until the remaining server
routes have been migrated safely.


## RTC Edge Function migration (2026-12-04)

- Added `supabase/functions/rtc/index.ts` for authenticated WebRTC room polling,
  membership, leave, and offer/answer/ICE signal delivery.
- Preserved the private Customer Care room check: only the caller and the staff
  member who answered that specific `care_live_calls` record can join or send
  signals in its `care-<call UUID>` room.
- Connected the WebRTC client to the Supabase Edge Function and obtain the
  participant ID from the verified Supabase Auth user rather than a TanStack
  server function.
- Removed the old `/api/rtc`, `/api/care-live`, and server-side call identity
  helper after switching their client call sites to Supabase Edge Functions.
- No live Edge Function deployment or database migration has been performed.
  Staging tests, Android/device tests, TURN configuration, and a complete
  remaining-server-route audit are still required.


## YouTube feed migration (2026-12-04)

- Added the authenticated `youtube-feed` Supabase Edge Function to read public
  YouTube channel/handle/playlist RSS feeds.
- The Lead Desk now invokes the Edge Function directly through the Supabase
  client. The old TanStack server function was replaced.
- YouTube remains the lesson-video host; videos are not copied into Supabase.
- The function is in source only and has not been deployed or staging-tested.


## Lead Desk access hardening — 9 Dec 2026

- Added a shared client access check that requires a live Supabase session and the authenticated `clinic-account` Edge Function to return an active account plus explicit `user_roles` grants.
- The Staff screen, Lead Desk screen, and direct Question Bank screen now fail closed when the server cannot verify the required grant. Local profile role and locally stored sub-admin flags are no longer sufficient to open those screens.
- The Question Bank screen additionally requires a global Director, Lead, or Admin grant, matching the existing `mc_is_bank_staff()` database policy. A branch-scoped Admin grant alone does not unlock the global Question Bank.
- Live account/role inspection: MCA01 remains active with its global `director` grant; MCS01 remains active with only the `student` grant. Read-only tests of the database role helpers returned false for MCS01 on staff and Question Bank checks, and true for MCA01.
- Existing database policies already reject Student-only grants for staff advert, media-review, and Question Bank operations. No role grants or database policies were changed, and the Director grant was not modified.
- Corrected swipe navigation so swiping changes the active tab without activating focused-tab mode; tapping a tab still enters focused mode.
- Remaining security audit: the shared `mc_current_user_has_role()` helper matches role names without checking `branch_id`. Some staff RLS policies therefore need a separate branch-scope review before branch-level isolation can be certified. This update specifically closes the Student/local-role bypass and does not claim the entire branch-permission model is complete.
- Build/typecheck and final CI verification are still pending. GitHub Actions runs for an earlier intermediate commit were cancelled by later pushes, and no run was returned for the latest source commit. Do not treat deployment or production readiness as verified.
