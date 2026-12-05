# Project State

- Supabase project ID: `mqykebttvxfwrtcyfpdf`
- Working branch: `supabase-only-no-grok-no-vercel`

## Environment variables and secret names

The application and its Supabase Edge Functions must reference the following environment variable names. Store secret values only in the appropriate secret manager; never commit values, print values, or expose them to browser code.

- Paystack: `PAYSTACK_SECRET_KEY`
- YouTube: `YOUTUBE_API_KEY`
- Google Drive OAuth: `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY`
- Gemini: `GEMINI_API_KEY`

**Credential handling rule:** NEVER pause or block implementation on a claim that a credential is missing. Always wire the exact environment variable name, implement the complete code path, and allow runtime configuration to supply the secret. Do not substitute fake credentials or hard-code secret values.

## Delivery state

- Task 1 — Paystack payments and wallet crediting: **COMPLETE**
- Task 2 — YouTube subscription verification and lesson reminders: **COMPLETE**
- Task 3 — Competition stages, scoring, scheduling, administration, practice, and question-bank workflows: **REMAINING**
- Task 4 — Teacher, assignment, parent, messaging, notification, finance/ledger, leaderboard, invite, and account-suspension workflows: **REMAINING**

Update this document as implementation commits land. A task is complete only when its code, database/security changes, and automated verification are committed.
