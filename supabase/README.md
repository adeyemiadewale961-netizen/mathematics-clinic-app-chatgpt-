# Supabase setup for Mathematics Clinic

This folder is the Supabase-native backend foundation for the phone app.

## Approved architecture
- Android phone app: frontend.
- Supabase: Auth, PostgreSQL, Row Level Security and Edge Functions.
- Google Drive: media/file storage through trusted server-side OAuth/Edge Functions.
- YouTube: lesson video hosting; store lesson metadata and video IDs/URLs in Supabase.
- No Grok services and no Vercel deployment.

## Google sign-in
1. In Supabase Dashboard, open Authentication → Providers → Google.
2. Configure the Google OAuth client ID and secret in the dashboard.
3. Set the Google OAuth redirect URI to the callback URL shown by Supabase.
4. Add the eventual app web origin and Android deep-link callback to Supabase Auth URL configuration.
5. Never place the Google OAuth client secret in the Android app or Git.

## Migration safety
The first migration creates app profiles and a role-assignment table, enables RLS, and grants no client ability to assign roles. It does not assign a Director automatically. A trusted, audited bootstrap process must establish the initial Director before role-based features are enabled.

Do not apply migrations to the live project until the SQL has been reviewed and the owner confirms the project is ready. This repository change does not modify the live Supabase database.

## Phone app configuration
Only the Supabase project URL and publishable/anon key may be shipped in the app. The publishable key is public by design; RLS is the security boundary. Never ship a service-role key, database password, Google OAuth secret, or Drive refresh token.

## Still to migrate
The existing app currently depends on Better Auth, TanStack Start server functions, a private DATABASE_URL, and PGLite fallback. These cannot be safely removed until every consumer is migrated to Supabase Auth, Supabase Data API/RPC and Edge Functions. The current change establishes the backend schema foundation only; it does not yet claim the app is production-ready.

## Question Bank security foundation

A reviewed SQL migration has been added for the Question Bank: separate question drafts/review, private written solutions with their own approval, video solutions, a global written-solution release switch defaulting OFF, and server-issued paid-access grants. See [QUESTION_BANK_SECURITY.md](./QUESTION_BANK_SECURITY.md).

This is database groundwork only. The current app's Question Bank and scan drafts still use browser-local state; the Gemini scanner still excludes written working; and the app UI is not yet wired to these tables. Do not describe the workflow as complete. The migration has not been applied to the live project.

## Coin wallet foundation

A reviewed, not-applied migration now establishes server-owned coin balances, an append-only idempotent ledger, owner-only balance/history reads, Director-controlled package and Friday-promotion settings, and a service-role-only atomic posting function. It does not perform Paystack verification, import local browser balances, or connect app coin actions. The full current coin mutation inventory is in [COIN_MUTATION_INVENTORY.md](./COIN_MUTATION_INVENTORY.md), and the migration plan is in [COIN_WALLET_MIGRATION_PLAN.md](./COIN_WALLET_MIGRATION_PLAN.md). Do not apply the migration or enable paid features without separate owner approval.


### Points wallet foundation

A second reviewed, not-applied migration (`20261204000800_points_wallet_foundation.sql`) adds server-owned points accounts and an append-only points ledger. It includes a trusted server-only points posting primitive and an atomic points-to-coins conversion using server-controlled settings (default: 1,000 points = 50 coins). It does not import browser balances or connect the app. Points/coin earning events still need trusted event verification and migration before the app can use these accounts.
