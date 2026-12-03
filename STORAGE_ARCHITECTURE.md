# Mathematics Clinic storage architecture — Supabase + Google Drive

## Approved architecture

1. **Supabase PostgreSQL:** the application's relational database and the intended home for approved/converted Question Bank records, user/account records, role assignments, coin ledger, competition records, and other structured application data.
2. **Google Drive:** profile pictures and all other image, document, audio, video, and media files. Keep the existing three Drive vaults and their rotation approach. Do not move media into Supabase Storage unless the owner changes this decision.
3. **Private credentials:** the deployed server uses `DATABASE_URL` for the Supabase PostgreSQL connection. Database passwords, Supabase secret keys, Paystack secret keys, Google OAuth client secrets, refresh tokens, and service-account private keys must remain in trusted server-side secrets. Never put them in the browser bundle, Android package, source ZIP, or Git repository.
4. **Public client configuration:** the Supabase Project URL and publishable key are public values. A publishable key is only safe alongside properly configured access controls; it is not a substitute for authorization or row-level security.

## Current implementation state

- The codebase already has a server-only PostgreSQL access layer (`DATABASE_URL`) and Better Auth persistence. It now identifies Supabase PostgreSQL as the production database target; the local PGLite database remains a development/preview fallback.
- The supplied Firebase profile-sync path was disabled and did not provide a working Firebase backend. Its UI/configuration placeholder has been removed. No Firebase SDK or active Firestore integration was found in the current source archive.
- The Supabase project exists, but the private PostgreSQL connection string has not yet been configured in the deployment environment. The Project URL and publishable key alone do not enable the server-side SQL connection.
- Question Bank records are still local app state. Approved-only sync, authenticated server functions, authorization checks, database schema, and RLS policies still need implementation and tests before cloud features can be enabled.
- Google Drive upload remains a partial endpoint-based integration. A configured folder and upload URL do not prove that every file type is securely uploaded.

## Required before production

1. Obtain the Supabase PostgreSQL connection string from Supabase Connect (prefer the Session pooler for serverless hosting) and configure it as the private `DATABASE_URL` deployment secret. Do not paste the database password into chat or commit it.
2. Enable the intended sign-in configuration and verify that each account receives a server-verified identity. The current app uses Better Auth; this package does not silently switch users to Supabase Auth.
3. Design and apply the app's Supabase SQL schema, including users/roles/branches, Question Bank, coin ledger, payments, competition entries/results, chat/calls, and audit records as needed.
4. Enable RLS on tables exposed through the Supabase Data API and create least-privilege policies. Server functions must independently verify the user, role, branch scope, and action permissions. Never trust client-supplied role, coin balance, payment status, score, or competition result.
5. Implement server-side transactions for coin debits/credits, Paystack verification, refunds, competition scoring, and approved Question Bank publishing.
6. Test unauthenticated access, cross-user access, branch isolation, Director-only actions, payment verification, migration rollback, and secret-leak prevention.
7. Complete the Google Drive upload service and test retries, file types, quotas, and credential isolation.

This package is a source-code migration step, not a claim that the Supabase backend is fully configured or production-ready.
