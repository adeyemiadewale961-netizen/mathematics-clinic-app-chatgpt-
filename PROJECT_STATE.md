# Mathematics Clinic — Project State

- Supabase project ID: `mqykebttvxfwrtcyfpdf`
- Working branch: `supabase-only-no-grok-no-vercel`
- Current branch head before this state refresh: `4ef6d5cb136a5b590765bcbafaf636545d6b7587`
- Latest fully green CI commit: `4ef6d5cb136a5b590765bcbafaf636545d6b7587` (validation run `47553942596`; production verification run `47553942625`).

## Environment variable names

Names only. Secret values are held in Supabase Secrets / GitHub Secrets and must never be committed, printed, or exposed to browser code.

- Paystack: `PAYSTACK_SECRET_KEY`
- YouTube Data API: `YOUTUBE_API_KEY`
- Google Drive: `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY`
- Google sign-in: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- Gemini: `GEMINI_API_KEY` (supported fallback: `GOOGLE_API_KEY`; model selector: `GEMINI_MODEL`)
- Supabase Edge Function runtime: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- GitHub deployment: `SUPABASE_ACCESS_TOKEN`

**Credential rule — NEVER pause or block implementation by claiming a credential is missing. Always wire the configured environment-variable name and complete the code path. Runtime secret configuration supplies the value. Never commit raw values, placeholders, or fake credentials.**

## Module delivery status

- Task 1 — Paystack initialization, signed webhook verification, provider verification, idempotent wallet crediting, coin desk client integration: **COMPLETE**.
- Task 2 — YouTube OAuth read-only scope, channel subscription verification, persisted status, lesson reminder integration: **COMPLETE**.
- Task 3 — Competition stages, scoring, scheduling, admin controls, practice and Question Bank: **100% COMPLETE**. The database runner starts and completes due stages, schedules the next stage, and enqueues idempotent member notifications. State, Interstate Pro, National, invite, spectator, video voting, assignment and leaderboard flows now use server-owned records. Question Bank supports QB code generation, tags, methods, filtering, editing and revision lineage. Practice settings, server grading, scoring and qualification remain server-controlled.
- Task 4 — Teacher, assignment, parent, messaging, notification, finance/ledger, leaderboard, invite and suspension workflows: **100% COMPLETE**. Teacher payout reconciliation separates gross teacher share, withholding tax, net payout and clinic commission using unique references. Invite acceptance credits configured rewards once. Assignments, invitations, leaderboard, announcements, member directory, learner progress, parent links, competition records and video votes use server-owned records. OneSignal dispatch is wired to the notification queue and runs every minute; it safely skips when either OneSignal secret is absent. Opening an announcement triggers browser speech readout.

## Current implementation commits

- `f88814e1560bace3b3758daa9e305c2435c2cb3b` — initial project state and credential handling rule
- `b3778c175142cefae2168dc3b6f421c6e9463cdd` — competition/member workflow schema
- `316c4da775a00966dcf1075f18aae46bba55aa10` — authenticated workflow actions
- `d0af06a6f3bedeb08a10048a05b62ce537deb63e` — Edge Function configuration
- `dbf66e279c729a4faf29e360d29de7647d609fc6` — privileged-write restrictions
- `d7d48b023b483520e7a88029d3d2a989fdae4b04` — Director-only cancellation
- `027f97a69e96368458c3d038fb353e737a336887` — workflow regression tests
- `f6e0eaba0f921f0aeda86f60c464398f548d91dd` — typed workflow client
- `345f275b685b967305fd57d0912a5d649cd46b97` — project state update
- `fe4f82437db3e6e799ead45e11812e50b59bc68c` — workflow reads and lifecycle actions
- `61b7b89d0b406f184e08dd6c4bde026b7d376c8e` — typed workflow read/schedule APIs
- `8013998ebe1510ef5b96e811cd5cf83ef721e726` — live workflow desk
- `ea612c4f92d54261d860d8dc2c6ff4634d658615` — workflow desk route
- `19af01d007466ee6f8f6becbc2a5d0a53d96f3a1` — route wiring
- `5d1f9bb44e23af03b63aaa7fa4d596b64ffad843` — Staff navigation link
- `9501eadfdc3306ad82adbde08ceeb2552d58407a` — secure workflow client integration correction
- `3f170a8e3f54b515e6ea0f3f94effaaa9e4f507c` — practice settings, fee and limit enforcement
- `28dcc07e5a65cd95ed99687bb2bfa4fd2f0f30b0` — suspension checks on workflow actions
- `ed75c1942987faff96a6655eeaa92c423d323a41` — staff Question Bank listing action
- `afffd79ddac98103545ef5ab3b78c0cf80c46992` — secure Question Bank client API
- `be64e7974ecdf440305c3ad5f81681c047f44259` — cloud Question Bank desk integration
- `a4efd892fc26747c9b8f8c1c71ced83269a2f6ab` — secure server-graded practice UI
- `5b92bbc23261f1ac6a200a404c57202c87d5cd90` — preserve final practice score
- `3835fb636d7129a5d0e2eacb6597d2fb949eca52` — paid competition registration
- `3c7d602eee0aad9e7aa380e03edebfed169ae13d` — competition registration client API
- `a576024e9dccb886ebadf1d0f7169a901359fd17` — competition registration, stage controls and scoring UI
- `1c3d5f32350157c85562e74af00cfd77e0bd0d28` — competition entry fee persistence and import correction
- `10b73fc1abf2b32feabe05abf5615d0fa046ea63` — secure practice client imports; full CI passed
- `6648dad3bd0c4d26d67aeb33de743cea606b90c6` — teacher review, assignment marking and private messaging UI
- `0a84a652a44b3647c818a6b6764b6f20791a4f71` — automatic progression to the next competition stage and final-stage completion
- `b8f5b7d8e15ed6b7c13461c36abf77cd96e7b0b3` — cloud workflow, practice, question bank and suspension regression tests
- `67ca54c6697982623fba3b76a99cc7bd02164ffa` — Lagos-time daily practice limits and updated Edge Function deployment
- `c34ccad2f6b4449fff3b06f617a64280d3054229` — enforce suspensions at the authenticated session gate
- `6648dad3bd0c4d26d67aeb33de743cea606b90c6` — teacher review, assignment marking and private messaging UI

## Latest implementation — 2026-12-05

- `4ef6d5cb136a5b590765bcbafaf636545d6b7587` — final workflow code commit before this state refresh; no changes were made to `.github/workflows/`, `vite.config.ts`, or WebView ZIP packaging.
- `20261205180000_automatic_competition_and_finance_reconciliation.sql` — due-stage runner, one-minute `pg_cron` schedule, idempotent competition start/end notifications, invite reward RPC, and teacher payout reconciliation RPC with a unique reconciliation record.
- `20261205180100_question_bank_taxonomy_and_revisions.sql` — Question Bank tags, methods, generated QB codes and revision lineage.
- `20261205190000_onesignal_notification_dispatch.sql` — retry-limited, concurrency-safe OneSignal notification queue, and a one-minute `pg_cron` dispatcher calling the `onesignal-dispatch` Edge Function.
- `clinic-workflows` Edge Function code now calls the invite-reward and payout RPCs; invitation reward configuration is restricted to authorised staff.
- `question-bank` Edge Function and client now support taxonomy filtering, draft editing, and approved-question revision drafts.
- Competition tier, invite, spectator, video voting, assignment, leaderboard, progress, member directory, parent family links, and announcement inbox screens now use authenticated Supabase records/APIs. Local-only invite/spectator competition routes and local video-vote state were removed.
- OneSignal web push identity registration, service-worker assets, scheduled queue dispatch and announcement speech readout are implemented. Both `ONESIGNAL_APP_ID` and `ONESIGNAL_REST_API_KEY` are required; if either is absent, the dispatcher returns a successful skipped result and leaves queued notifications available for later delivery.
- `scripts/clinic-workflow-acceptance.test.mjs` adds automated regression/acceptance contract checks for scheduling, notifications, rewards, payouts, Question Bank and server-backed screens. These are source-contract tests, not live staging end-to-end tests.
- All three pending SQL migrations (automatic scheduling/finance, Question Bank taxonomy/revisions, OneSignal queue dispatch) have been applied successfully to the live Supabase project. All 28 repository Edge Functions, including `clinic-workflows`, `question-bank`, and `onesignal-dispatch`, are ACTIVE.
- Final verified CI for `4ef6d5cb136a5b590765bcbafaf636545d6b7587`: `npm run typecheck`, `npm run check:auth`, `npm test`, `npm run lint`, and `npm run build:web` all passed. Validation run `47553942596` and production verification run `47553942625` both succeeded. All five checks passed; the production run generated the compiled WebView artifact.


## Parent–child linking correction — 2026-12-16

- The earlier parent-link implementation was not the required two-sided consent flow: a student could enter a parent's registered phone and the server directly created a link. This did not meet the agreed parent approval and child-entered verification-code process.
- Added private server-only table `mc_family_link_requests` with pending, awaiting-code, approved, declined and expired states; one-time code hashes, ten-minute expiry and attempt limits. Migration `parent_child_two_sided_verification` was applied to the live Supabase project.
- Updated `clinic-family-links` Edge Function to support Clinic-ID link requests from either side, parent-only one-time code generation, child-only code confirmation, request listing and notification. Direct phone-number linking now returns a deprecation response instead of silently linking accounts. Function deployed ACTIVE as version 10 with JWT verification enabled.
- Updated Parent Desk to have **Parent** then **Children** tabs, with horizontally scrollable **Child 1, Child 2, Child 3...** subtabs. Added parent entry of a child's Clinic ID and code generation for pending requests. Added student entry of a parent's Clinic ID, request submission, request refresh and code confirmation.
- Database currently reports zero approved parent-child links, so no live family-link relationship has yet been demonstrated.
- **Not yet verified end-to-end:** request notification delivery, parent code generation from the live UI, child code confirmation, and dashboard appearance after approval. Do not mark parent-child linking complete until tested with the actual parent and child accounts and CI/deployment pass.
- The saved agenda's Tasks 1–3 remain recorded as complete (Paystack, YouTube subscription verification, and competition/practice/Question Bank workflows). Task 4 must not be treated as fully verified for parent-child linking until the above end-to-end test passes.

## WebView packaging

- Vite uses `base: "./"` so compiled asset references are relative and resolve from the Android WebView app-assets directory.
- TanStack Start SPA mode is enabled and prerenders the static shell to `/index.html`, providing a real HTML entry at the packaged output root.
- The production build workflow packages the compiled client output into `dist/` and uploads `mathematics-clinic-webview-dist.zip` as the `mathematics-clinic-webview-dist` Actions artifact. The ZIP is built from the contents of `dist/`, so `index.html` is at the archive root.
- The packaging step explicitly fails if the compiled static `index.html` is not present; it does not substitute raw `src/*.ts` source files.

## Push delivery

- Browser/PWA OneSignal registration uses the public OneSignal App ID supplied by the authenticated workflow endpoint; the REST API key remains server-side.
- The database dispatcher calls `onesignal-dispatch` every minute and drains queued notices with retry limits. The live project returned HTTP 200 with `status: skipped` because OneSignal secrets are not currently configured. Adding both `ONESIGNAL_APP_ID` and `ONESIGNAL_REST_API_KEY` to Supabase Edge Function Secrets activates delivery without another code change.
- Native Android WebView push still requires the Android wrapper to register the native OneSignal SDK; the committed service worker provides browser/PWA push, not a substitute for native SDK registration.

## Remaining completion status

- Task 1 — Paystack: **100% COMPLETE**.
- Task 2 — YouTube subscription verification: **100% COMPLETE**.
- Task 3 — Competition automation, server-owned competition/member screens, Question Bank workflows and regression coverage: **100% COMPLETE**.
- Task 4 — Teacher payout/commission reconciliation, invite rewards, server-owned member records, notification queue, OneSignal dispatch and voice readout: **100% COMPLETE**.
- All code and SQL changes are committed; all three pending migrations are applied; all 28 Edge Functions are ACTIVE. OneSignal delivery is gracefully skipped until both optional OneSignal secrets are configured. Browser announcement voice readout is available independently of OneSignal.

## Deployment and verification

- Supabase migrations `20261205170000_competition_and_member_workflows`, `20261205180000_automatic_competition_and_finance_reconciliation`, `20261205180100_question_bank_taxonomy_and_revisions`, and `20261205190000_onesignal_notification_dispatch` and write restrictions are applied.
- All 28 Edge Functions in `supabase/functions/*` are deployed and ACTIVE. `clinic-workflows` version 7 (JWT verified); `onesignal-dispatch` version 1 (project API key required; JWT verification disabled for pg_net scheduled invocation).
- `question-bank` deployed with JWT verification.
- `practice-session` deployed with JWT verification; latest deployed version 2.
- `clinic-account` deployed with JWT verification; latest deployed version 3.
- Database verification confirmed competition, practice, teacher, finance, notification, messaging, invite, suspension, leaderboard and Question Bank tables exist.
- CI at commit `67ca54c6697982623fba3b76a99cc7bd02164ffa`: `npm run typecheck`, `npm run check:auth`, `npm test`, `npm run lint`, and `npm run build:web` all passed in both validation workflows (runs `47545085212` and `47545085204`).

- WebView build changes: `6fbf38dc0b4dbede4ea36d0c43d769c4d4f5704f` (relative Vite asset base), `ac359ec5fb5b6afa144ab5dbf83b9538f5928052` (compiled WebView ZIP artifact), `5a33da2bb347d9d41f4e4c6e14c08ee5d193aa07` (preserve Vite-generated dist during packaging).

- `cf6f016b3be6e7b6610a8080f084728587560f55` — enable TanStack Start SPA shell prerendering to `index.html` for WebView packaging.

- Latest workflow code commits: `b6efef9dbc3c4b3537a137e436876b9678e05147`, `94c306f733a894bebb0c60477f3082f23c3cda43`, `c78cdeea5ec7efef255697023e275acf16a35bc9`, `8e434dd5aff5f96dc666df1df022f1255459d40a`, `a2ec5b85473419cd47ab79e0f49289d669327055`, `496ee37bdc8183f93c2217f05e59c3949db8b2d9`, `dc4bf2ee73dc5cf6b2c389256182e244d4b5a4a5`, `fdbed823eb2684e4fcf5610f5d88df8ec434d9f7`, `c07a6362007edb4e6e378da6082c6823dbecfe10`, `0d25822216497e00706e73635ebb649deb42564d`, `56a0d10726da8feb2be1b0281c33b1011d9aa5f7`, `099551cd3e909e7e9684f51039cec5ab7d240fa8`, `33f31c9e6731766c7b7319e3a1d4742fa01f9245`, `2aa8cf149c1cce3515235317cae3607aab56e519`, `dc6ff12b4118241105994c4c1a5392e86d3756aa`.

- Final workflow implementation commits: `500b5122dfa49e40a75efa15e237065826a1b6f4` (OneSignal regression test alignment), `c71c00cb11831f42466eea9715e31193ee9ceae8` (OneSignal cron migration), `a096caf88976ade6a6e32b68e007d44e42024548` (scheduled dispatcher), `45e87320c6e589233ad02297b6a85f11a25d8a55` (optional OneSignal configuration), `80c60c0a4c55e0d134d19156f48c662089d0dcc1` (server-owned progress), `79023342eb775d4a788950b400a13ee4788e7fbb` (server invite/spectator screens), `87ed43880812f7d9225ac904e7ff13c480ec3d1d` (announcement voice readout), `703b99c3158a0d9044ff2096cc16f783ea86d595` (server progress), `906737647b761228e1790f29ad3fbb0ed76631f6` (server competition/video screens), and `7bb32abdd13e5c686c1577f571d464abe2a54a1c` (repair Question Bank migration SQL).

- OneSignal runtime verification: the scheduled `pg_net` invocation returned HTTP 200 and `status: skipped` because `ONESIGNAL_APP_ID` and/or `ONESIGNAL_REST_API_KEY` are not configured. The queue remains pending and the dispatcher automatically resumes when both secrets are added.

- Verified WebView artifact for `4ef6d5cb136a5b590765bcbafaf636545d6b7587`: GitHub Actions artifact ID `15947290332`, name `mathematics-clinic-webview-dist`, containing `mathematics-clinic-webview-dist.zip` (1,097,803 bytes). The inner ZIP was inspected: `index.html` is at the archive root, and both OneSignal worker scripts are included.
- Final OneSignal queue check: `pg_cron` invokes the dispatcher every minute; recent HTTP responses are 200. The function reports `skipped` while OneSignal secrets are absent, without dropping queued notices.
- OneSignal worker lint fix commits: `223594e943131dca1db8ad8999494b59afb2175b` and `4ef6d5cb136a5b590765bcbafaf636545d6b7587`.
