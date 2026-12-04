# Mathematics Clinic — Supabase-only migration

## Approved architecture

- Android app: user-facing frontend.
- Supabase: the only application backend (Auth, PostgreSQL, RLS, and Edge Functions).
- Google Drive: media-file storage, preserving the owner's three-vault rotation.
- YouTube: lesson-video hosting.
- Do not add Grok/xAI, Better Auth, Vercel hosting, or another application backend. Google Gemini is the approved AI provider for exam-page photo scanning.
- Never place service-role keys, database passwords, OAuth secrets, Paystack secrets, or Drive credentials in the app, APK, repository, or chat.

## Implemented in the migration branch

- Supabase browser authentication for Google and X OAuth using PKCE and persistent sessions.
- Server-side Supabase token verification and the initial profile, role, and role-audit SQL foundations.
- Director-authorized `assign-role` Edge Function with an atomic role assignment/audit database function.
- Direct-dial Customer Care: the learner taps **Call Customer Care**, the call immediately rings on the staff dashboard, and staff can answer or decline. The obsolete student request-queue API and queue Edge Function have been removed.
- `care-live` Edge Function for direct call creation, staff ringing, answer, decline, end, and call-state polling.
- `rtc` Edge Function for authenticated WebRTC room membership and offer/answer/ICE signaling. Private Customer Care rooms are restricted to the caller and the staff account that answered that exact call.
- The app's Customer Care and WebRTC clients call Supabase Edge Functions directly. The old `/api/care-live` and `/api/rtc` routes have been removed.
- Supabase SQL schema for direct calls and RTC signaling, with RLS enabled and browser-role table privileges revoked.
- `youtube-feed` Edge Function for public YouTube channel/playlist RSS. The Lead Desk now calls it directly; lesson videos remain on YouTube.
- `scan-exam-page` Edge Function for exam-page image reading with Google Gemini 2.5 Flash-Lite using Google's free API tier (no paid billing). It verifies Supabase Auth and Director/Lead/Admin role, and keeps the Gemini key on the Edge Function server. The scan screen now calls this function directly.
- Removed the unused Grok preview connector subsystem, Grok-branded PWA injection, and Grok preview host bridge.
- Kept the old `migrations/0003_customer_care_queue.sql` as historical migration history only. It is not an active app workflow; no live legacy table has been dropped.

## Remaining work before Supabase-only production

1. Create a Google AI Studio API key on a project with no billing account attached, add it to Supabase Edge Function secrets as `GEMINI_API_KEY`, and test `scan-exam-page` in a non-production project. The code uses Gemini 2.5 Flash-Lite's free tier only; if free quotas are exhausted, scanning must wait. Google states that free-tier submitted content may be used to improve its products. The secret has not been configured and the function has not been deployed.
2. Migrate the Google Drive upload path into a secure Supabase Edge Function while preserving the three-vault rotation. Current upload handling still uses the configured vault upload URL from the app.
3. Complete synchronization of local application data (profiles, question bank, coins, payments, competitions, settings, and other records) to Supabase with reviewed schemas, transactions, and RLS.
4. Deploy and test the Edge Functions against a non-production Supabase project; test sign-in, role checks, private calls, RTC, and YouTube feed behavior.
5. Configure TURN and production push notifications for reliable mobile calls. Background/closed-app ringing is not yet implemented.
6. Remove the remaining Vercel/Nitro server runtime only after every remaining server function has been replaced. The Google Drive upload path and any other remaining server functions must be migrated before removing the runtime.
7. Complete security review, Android release checks, offline/sync tests, and real-device testing.

## Validation and safety

- The CI workflow runs a frontend build without applying migrations, TypeScript checks, automated tests, and lint.
- Check the latest GitHub Actions run before claiming the latest changes passed.
- No live Supabase migration has been applied by this work.
- Do not apply migrations to the live Supabase project without separate, explicit owner approval.
- Do not deploy Edge Functions or change production settings without separate, explicit owner approval.
- Do not merge the draft pull request without explicit owner approval.
- Do not claim support for 100,000 or 1,000,000 users without load testing and a reviewed capacity plan.

## Credential incident

A legacy Grok preview OAuth client secret appeared in earlier Git history. Removing it from current source does not erase old commits or forks. Treat it as compromised and revoke/rotate it with its issuer. This migration work has not revoked it.

## Question Bank work added to the migration branch

- Added a reviewed-but-not-applied SQL foundation for secure question records, independent written-solution approval, separately controlled video solutions, the Director's global written-release switch (default OFF), server-issued coin-access grants, and review audit records.
- Student RLS reads only approved questions. Written-solution reads require an approved question, approved written solution, global release ON, and a server-issued written grant. Video-solution reads require a separate server-issued video grant and do not depend on written-solution approval/release.
- The browser cannot create access grants. Trusted Edge Functions still need to implement payment/coin verification and transactional grant creation.
- This is not yet a completed Question Bank feature: existing question and scan state is still local to the browser, Gemini currently discards scanned solution steps, and the staff/student screens are not yet connected to the new schema. See `supabase/QUESTION_BANK_SECURITY.md`.
