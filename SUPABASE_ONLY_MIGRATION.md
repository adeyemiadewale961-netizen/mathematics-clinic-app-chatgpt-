# Supabase-only backend migration (owner-approved)

## Non-negotiable architecture
- Android phone app is the user-facing frontend.
- Supabase is the only application backend: Supabase Auth, PostgreSQL, Row Level Security, and Supabase Edge Functions.
- Google Drive remains the media-file store. Google Drive credentials/tokens must be held only by trusted Edge Functions or a secure OAuth flow; never embed service-account private keys or refresh tokens in the APK.
- YouTube remains the lesson-video host. Store video IDs/URLs and lesson metadata in Supabase; open/embed lessons from the app.
- Do not deploy to Vercel. Do not add another application-hosting backend.
- Remove all Grok authentication, broker, preview-client, platform-extension, and Grok-branded PWA/install dependencies.

## Current source findings (verified from main)
- Authentication is currently Better Auth federated through `https://auth.grok.me`; the Google/X providers are brokered and use a hard-coded preview client credential in `src/lib/auth/preview.ts`. This must be removed and the exposed preview credential must be considered compromised; do not reuse it.
- The client auth layer, popup flow, session cookie names, gate-session identity, auth tests and PWA plugin are coupled to Grok preview behavior.
- `vite.config.ts` imports the Grok PWA plugin and configures Nitro with `preset: "vercel"`.
- The app uses TanStack Start server functions and a server-side `pg` connection. This is not a static Android-only frontend and cannot simply have its server runtime removed without replacing server functions.
- `src/lib/db.ts` uses private `DATABASE_URL` with node-postgres and falls back to local PGLite. A private database URL must never be put in the APK.
- The current app has substantial local Zustand state. The approved Question Bank and other structured records are not yet comprehensively synchronized to Supabase.
- Google Drive integration is partial; YouTube lesson metadata/link handling is not yet confirmed as a complete production integration.

## Required implementation sequence
1. Replace Better Auth/Grok with Supabase Auth. Use Supabase Google OAuth directly; configure Google as a provider in Supabase Auth. Use Supabase session handling in the phone app. Verify identity server-side in Edge Functions; never trust a client-supplied user ID or role.
2. Move privileged server operations from TanStack Start server functions into Supabase Edge Functions. Keep PostgreSQL access behind RLS and narrowly scoped RPC/functions. Do not expose service-role keys or database passwords in the APK.
3. Build the Supabase schema and migrations for accounts, profiles, role assignments, branches, approved Question Bank records, coins/ledger, competitions, payments, notifications, calls/signaling and audit events as required by the actual app. Enable RLS and least-privilege policies before enabling client data access.
4. Convert the phone frontend to call Supabase Auth/Data API/Edge Functions directly. Produce a static frontend build suitable for Android packaging; remove the need for Nitro/Vercel hosting.
5. Implement Google Drive upload/download through Edge Functions and a secure Google OAuth/credential strategy. Keep the owner's three configured Drive vaults and rotation requirements. Never ship Drive secrets in the client.
6. Keep YouTube as a lesson provider: store lesson metadata and video IDs/URLs in Supabase; do not upload lesson media to Supabase or Drive unless the owner changes the storage decision.
7. Remove Grok PWA middleware/plugin, popup route, Grok extension script, Grok env vars, Grok-only files/tests/docs, and all Vercel-specific preset/configuration. Replace required PWA manifest/install behavior with platform-neutral web/PWA assets only if still needed.
8. Add tests for authentication, role/branch authorization, RLS, Edge Function authorization, offline behavior, media access, payment/coin integrity and Android release packaging.

## Safety and release gates
- Do not run database migrations against the owner's live Supabase project until the schema has been reviewed and the owner explicitly approves the migration.
- Do not enable real payments, paid calling, recording, or privileged admin actions until server-side authorization and transaction tests pass.
- Do not claim readiness for 100,000 or 1,000,000 users without load tests and a reviewed capacity plan.
- No production credentials belong in GitHub, APK assets, client environment variables, or chat.
- This branch is a migration work branch, not a completed migration or deployable release.

## Credential incident note

- A legacy Grok preview OAuth client secret was present in the repository's source history. The literal has now been removed from the current working-tree version of `src/lib/auth/preview.ts`, and the legacy auth module no longer has a usable baked-in preview client credential.
- Removing a secret from the current file does **not** erase it from earlier Git commits or forks. Treat the old credential as compromised and revoke/rotate it with the system that issued it. Do not reuse it or copy it into Supabase, GitHub, or the phone app.
- The old Better Auth/Grok integration is still present pending the full Supabase Auth migration; this security cleanup is not evidence that Grok has been fully removed.
