# Mathematics Clinic storage architecture — Supabase + Google Drive + YouTube

## Approved architecture

1. **Phone app:** the Android app is the user-facing frontend. It must not contain private server credentials or depend on a separately hosted application server.
2. **Supabase:** the only application backend. Use Supabase Auth for identity, PostgreSQL for structured records, Row Level Security (RLS) for data access, and Edge Functions for trusted operations.
3. **Google Drive:** the media-file store for profile pictures and other image, document, audio, video, and media files. Keep the owner's three configured Drive vaults and their rotation approach. Do not move media into Supabase Storage unless the owner changes this decision.
4. **YouTube:** lesson-video hosting. Store video IDs/URLs and lesson metadata in Supabase; open or embed lessons from the phone app. Do not copy lesson videos into Supabase Storage or Google Drive.
5. **Credentials:** Supabase secret/service-role keys, database passwords, Paystack secret keys, Google OAuth client secrets, refresh tokens, and service-account private keys must remain in trusted Supabase Edge Function secrets. Never put them in the browser bundle, Android package, source ZIP, Git repository, or chat.
6. **Public client configuration:** the Supabase Project URL and publishable key may be included in the app. A publishable key is safe only when RLS and authorization are correctly configured; it is not an authorization mechanism.

## Required implementation

- Replace Better Auth and every Grok authentication/broker dependency with Supabase Auth. Configure Google sign-in in Supabase Auth and verify the resulting session.
- Move privileged operations currently implemented as TanStack Start server functions or API routes into Supabase Edge Functions or narrowly scoped PostgreSQL functions.
- The app may use the Supabase client SDK for authenticated Data API access. Every exposed table must have RLS enabled and least-privilege policies. Never trust a client-supplied user ID, role, branch, coin balance, payment status, score, or competition result.
- Build and test the complete schema for accounts, profiles, roles, branches, approved Question Bank records, coins/ledger, competitions, payments, notifications, calls/signaling, and audit events before enabling those features.
- Implement Google Drive upload/download through Edge Functions with a secure Google OAuth/credential strategy. Preserve the three-vault rotation requirements.
- Keep YouTube as the lesson provider; store metadata and video IDs/URLs in Supabase.
- Produce a static frontend build for Android packaging. No Vercel, Nitro application hosting, Grok services, or other application-hosting backend is part of the approved design.
- Preserve offline/local functionality where required, with a deliberate sync and conflict-resolution strategy when connectivity returns.

## Current implementation status (do not mistake foundation for completion)

- A Supabase project exists and its URL/publishable key have been configured in project notes. The private database connection has not been validated in this migration work.
- A first Supabase SQL foundation has been added on the migration branch for user profiles, role assignments, and role audit records. A Director-only role-assignment Edge Function has also been added.
- The profile/role migrations have **not** been applied to the live Supabase project. Do not apply them without a separate explicit owner approval.
- The application source still contains Better Auth, Grok broker/provider code, TanStack Start server functions/API routes, Nitro/Vercel configuration, and PGLite fallback code. These must be migrated in dependency order; do not delete them prematurely.
- Question Bank and other structured app records are not yet comprehensively synchronized to Supabase.
- Google Drive integration is partial and YouTube lesson metadata/link handling has not yet been verified as a complete production integration.
- No complete migration build, end-to-end test, security review, or load test has been confirmed.

## Release and security gates

1. Review every schema migration and RLS policy before applying it to the live project.
2. Test sign-in, sign-out, token refresh, account linking, user isolation, branch isolation, Director-only actions, and audit logging.
3. Test coin/payment operations as atomic server-authorized transactions; never credit coins based only on a client callback.
4. Test Drive credential isolation, upload retries, file types, quotas, and vault rotation.
5. Test offline use, queued writes, sync conflicts, and recovery after reconnecting.
6. Verify Android release packaging and ensure no private keys or secrets are present in the APK.
7. Do not claim support for 100,000 or 1,000,000 users without load testing and a reviewed capacity plan.

This document describes the approved target architecture, not a claim that the migration is complete or production-ready.


## User-owned backup and retention protection

A user's own chat voice recordings are cached in the device's IndexedDB when recorded. Received voice notes are not fetched automatically and are not persisted merely by previewing them; users choose Load and may then choose Download to this phone. The IndexedDB cache is best-effort and may be cleared by the operating system or browser; it is not a substitute for a durable personal Google Drive backup.

Each user can connect their own Google Drive. Mathematics Clinic copies that user's voice note into their personal Drive, then checks the resulting Drive file ID, size, and non-trashed state before recording a verified backup. Only the file owner can request removal of the Mathematics Clinic backend copy. The deletion endpoint re-checks the personal Drive backup immediately before deleting the app-owned copy. The user's personal Drive backup and local device cache are not deleted.

If the personal Drive connection is missing, the backup cannot be verified, or the Google Drive file is missing/trashed/size-mismatched, deletion is refused. Customer Care bulk deletion preflights all attached voice notes and refuses the entire request deletion if any required backup is not verified. No automatic cleanup job is permitted to bypass these checks.

This workflow currently covers chat and Customer Care voice notes tracked in `mc_chat_voice_drive_assets`. Other file classes need their own verified backup adapters before they may be cleaned up.
