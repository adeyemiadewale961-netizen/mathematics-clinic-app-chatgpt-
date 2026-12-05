# Project State

- Supabase project ID: `mqykebttvxfwrtcyfpdf`
- Working branch: `supabase-only-no-grok-no-vercel`

## Environment variable names

Names only are recorded here. Secret values belong only in the Supabase/GitHub secret stores and must never be committed, printed, or exposed to browser code.

- Paystack: `PAYSTACK_SECRET_KEY`
- YouTube Data API: `YOUTUBE_API_KEY`
- Google Drive OAuth and token encryption: `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY`
- Supabase Google sign-in: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- Gemini: `GEMINI_API_KEY` (supported fallback: `GOOGLE_API_KEY`; model selector: `GEMINI_MODEL`)
- Supabase Edge Function runtime: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- GitHub deployment workflow: `SUPABASE_ACCESS_TOKEN`

**Credential handling rule:** NEVER pause or block implementation on a claim that a credential is missing. Always wire the environment variable name and complete the code path. Runtime secret configuration supplies the value. Never insert fake credentials or hard-code secret values.

## Delivery state

- Task 1 — Paystack checkout, signed webhook verification, idempotent wallet crediting: **COMPLETE**
- Task 2 — YouTube OAuth subscription verification and lesson reminders: **COMPLETE**
- Task 3 — Competition stages, scheduling, scoring, qualification, administration, practice settings and question-bank integration: **IN PROGRESS — competition lifecycle schema and authenticated workflow actions are committed; complete client/admin screens and full scheduling automation remain to be integrated.**
- Task 4 — Teacher, assignment, parent, messaging, notification, finance/ledger, leaderboard, invite and account-suspension workflows: **IN PROGRESS — workflow schema and authenticated server actions are committed; complete client surfaces, automated ledger reconciliation, leaderboard refresh scheduling and suspension enforcement across all sign-in paths remain to be integrated.**

## Task 3 and Task 4 implementation commits

- `b3778c175142cefae2168dc3b6f421c6e9463cdd` — competition and member workflow data model
- `316c4da775a00966dcf1075f18aae46bba55aa10` — authenticated workflow Edge Function
- `d0af06a6f3bedeb08a10048a05b62ce537deb63e` — Edge Function configuration
- `dbf66e279c729a4faf29e360d29de7647d609fc6` — restricted privileged workflow writes
- `d7d48b023b483520e7a88029d3d2a989fdae4b04` — Director-only competition cancellation
- `027f97a69e96368458c3d038fb353e737a336887` — workflow regression tests
- `f6e0eaba0f921f0aeda86f60c464398f548d91dd` — typed client API for workflow actions

The competition/member workflow migration has been applied to the configured Supabase project, and the `clinic-workflows` Edge Function is deployed with JWT verification enabled. This state file must be updated as the remaining client integration, automation and end-to-end verification are completed.
