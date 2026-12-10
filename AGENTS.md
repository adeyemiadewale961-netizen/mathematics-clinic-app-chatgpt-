# Mathematics Clinic — repository instructions

## Product and architecture

- This repository contains the Mathematics Clinic application.
- The Android app is the user-facing frontend.
- Supabase is the only application backend: Supabase Auth, PostgreSQL, Row Level Security (RLS), and Supabase Edge Functions.
- Google Drive remains the media-file store, preserving the owner's three-vault rotation.
- Google Gemini 2.5 Flash-Lite on the free API tier is the approved provider for exam-page photo scanning. Call it only from the authenticated `scan-exam-page` Supabase Edge Function; keep `GEMINI_API_KEY` in Supabase Edge Function secrets. Never enable paid billing or silently switch to a paid model. Free-tier quota exhaustion must produce a wait/retry-later response, never a paid fallback. Google may use free-tier submitted content to improve its products; account for this before scanning confidential material.
- YouTube remains the lesson-video host.
- Do not add Grok/xAI, Better Auth, Vercel hosting, or another application backend.
- Do not put service-role keys, database passwords, OAuth secrets, Paystack secrets, or Drive credentials in the browser, APK, repository, or chat.

## Customer Care calling — important product requirement

- Learners call directly from the Customer Care menu. The learner taps **Call Customer Care** and the call immediately rings on the staff dashboard.
- Staff may answer or decline; either participant may end the call.
- There must be no student request form, request queue, waiting-list submission, or staff assignment workflow.
- Private Customer Care audio rooms must only admit the learner who dialled and the staff account that answered that exact call.
- Do not restore the retired `care_call_requests` queue implementation.

## Parallel coding-agent workflow

- The project owner wants work divided between ChatGPT and GitHub Copilot when Copilot cloud agent is available.
- ChatGPT coordinates the blueprint, audits implementation, defines bounded work packages, reviews all diffs and CI, and owns workstreams not assigned to Copilot.
- Copilot receives one clearly scoped GitHub issue at a time, works only on its own feature branch, and opens a pull request. Do not assign overlapping files/workstreams to two agents simultaneously.
- Creating an issue does not start Copilot. A user with eligible GitHub Copilot cloud-agent access must explicitly select **Copilot** in the issue's Assignees menu. Cloud agent requires an eligible paid GitHub Copilot plan; never promise autonomous Copilot work on a free plan.
- Agents must inspect current code, migrations, RLS and existing workflows before implementation; reuse existing architecture; add tests; and report unresolved owner decisions rather than guessing.
- No agent may merge a pull request, apply a live database migration, deploy an Edge Function, or change production settings without separate explicit owner approval.
- ChatGPT must review Copilot's pull request, security boundaries and required CI before recommending merge.

## Database and deployment safety

- Never apply a migration to the live Supabase project without separate, explicit owner approval.
- Architecture approval is not database migration approval.
- Never deploy an Edge Function or change production settings without explicit approval.
- Do not merge the migration pull request without explicit owner approval.
- Keep the migration pull request in draft until the full backend migration, security review, and staging/device tests are complete.
- Preserve historical migrations when removing an obsolete workflow; do not drop legacy tables or data without a separate reviewed preservation plan.

## Development and validation

- Use the repository's locked dependencies and update `package-lock.json` only through npm when dependencies change.
- `npm run build:dev` builds the app without applying database migrations.
- Do not run `npm run build` while it still includes `db:migrate` unless the owner explicitly approves the target database operation.
- Run `npm run typecheck`, `npm test`, and `npm run lint` after changes.
- The `.app-env.json` file carries only local `VITE_*` string overrides; it is not a secret store.
- Keep user-facing explanations simple and do not claim that code is deployed, production-ready, or tested unless that has been verified.
