# Mathematics Clinic — blueprint gap audit (10 December 2026)

Scope: cross-check of the 9 December 2026 **Mathematics Clinic Master Prompt & Outstanding Work** PDF against the current `supabase-only-no-grok-no-vercel` source branch and read-only Supabase schema inspection. This is an audit, not a claim that the features below are complete.

## Verified gaps

### 1. Parent / Teacher / Student TTT and personal tasks
- The existing `mc_director_tasks` table and `director-control` Edge Function implement Director-assigned tasks for authorised staff/manager accounts.
- The `StaffTasksScreen` is explicitly labelled “My assigned tasks” and only handles Director-assigned work.
- No separate personal TTT/task-planner table or parent-created child-task workflow was found in the inspected public schema. `mc_task_activity_log` is a status audit log for the existing staff-task system, not a personal task planner.
- The blueprint's parent/teacher/student self-scheduled tasks, parent-created child tasks, completion/not-completed tracking and spoken scheduled reminders remain unverified/not implemented.
- The notification queue exists, but that alone does not implement task recurrence, app-closed alarms or spoken task reminders.

**Next:** implement a separate, secure task/TTT workflow. Enforce parent-child link checks server-side. Do not infer recurrence, alarm behavior while app is closed, exact TTT expansion, voice or notification permission behavior; these are open owner decisions in the PDF.

### 2. Research workflow
- `ResearchScreen` in `src/components/clinic/more.tsx` reads and writes the client-side `useClinic` store (`submitResearch`, `setResearch`, `shareResearch`) rather than the Supabase research submission table.
- The live `mc_research_submissions` table currently has zero rows. Its current columns are limited to owner, title, questions, optional audio path, status and basic review metadata.
- No `research-control` Supabase Edge Function exists in the current function directory.
- The inspected table does not yet represent the full blueprint: submission-fee transaction, revision/decline lifecycle, Gemini video conversion/review, YouTube publishing/linkage, role-and-level distribution scheduling, response collection, delayed analytics, downloadable PDF report and report-download payment.
- Therefore the visible “Pay and submit” label and local approval/share controls must not be treated as a verified cloud payment/research pipeline.

**Next:** replace local-only state with authenticated server-owned submissions and review states, then build distribution/response/reporting stages. The research template, fee source and report details remain owner decisions where the PDF marks them unresolved.

### 3. Share What You Learned
- `ShareWhatYouLearned` currently records a video with browser `MediaRecorder`, creates a local object URL, and lets the user share/download the file from the device.
- Its own UI states that the video remains on the device and is not uploaded or published by Mathematics Clinic.
- The existing Drive media Edge Function accepts only `advert_video` and `profile_photo`; its review queue is for those media types. The existing database check constraint also permits only those two kinds.
- Thus Drive upload, admin preview/approval for learner-created clips, YouTube publishing, and returning the published link are not implemented in this flow.

**Next:** add an explicit learner-video media type and a secure Drive review/publish lifecycle, preserving server-side OAuth secrets and existing media review authorization. Do not claim YouTube publishing is available until the actual OAuth/publish flow and return link are verified.

### 4. Lesson watch-time reporting
- Server-measured watch sessions exist in `mc_lesson_watch_sessions` with user, lesson video, start/ping times and watched seconds; the lesson-watch migration includes server-side heartbeat accounting and hourly reward logic.
- The table currently has zero session rows.
- The inspected session schema has no monthly roll-up or explicit parent/teacher owner field. The Director panel currently exposes watch-hour reward settings, not the blueprint's monthly report by video, month, content owner and total.
- Monthly reporting and owner attribution therefore remain unverified/incomplete.

**Next:** design a server-calculated monthly report keyed by calendar month and individual video, with verified attribution to the publishing teacher/parent. Keep reward accounting separate from reporting and test month-boundary/time-zone behavior.

### 5. Parent-child linking and dashboard evidence
- `mc_parent_child_links` exists but currently has zero rows.
- The blueprint requires multiple child/guardian links, child activity notifications, learning progress, competition results and coin balance in the parent dashboard.
- A table's existence does not prove the end-to-end linking and dashboard experience. Verify the actual parent account flow, authorization and cross-device data before marking it complete.

### 6. Support, terms and role-specific content
- The PDF marks the Support tab as unverified and calls for role-specific counseling/customer care, advert rules and Terms of Use.
- These should be audited individually against current UI, server permission checks and privacy behavior; do not infer completion from a navigation label alone.

## Confirmed architecture and safety boundaries
- Repository: `adeyemiadewale961-netizen/mathematics-clinic-app-chatgpt-`
- Working branch: `supabase-only-no-grok-no-vercel`
- Supabase project: `mqykebttvxfwrtcyfpdf`
- Supabase-only backend; Google Drive for media; YouTube for lesson/public video hosting.
- Keep the existing four-digit PIN.
- Never expose service-role keys, database passwords, OAuth secrets, Paystack secrets or Drive credentials to browser/APK code.
- Do not deploy Edge Functions, apply live migrations, change production settings or merge without separate explicit owner approval.
- Run the required validation checks on proposed code: `typecheck`, `check:auth`, `test`, `lint`, and `build:web`. Do not use `npm run build` if it triggers a live database migration.

## Parallel agent work allocation
- **Copilot work package:** issue #15, Parent/Teacher/Student TTT and parent-created child task workflow. It must use a separate feature branch and submit a PR; do not overlap its files with another agent.
- **ChatGPT coordinator work:** inspect the research/media/watch-reporting gaps, maintain the requirements audit, review Copilot's PR and CI, and take a separate non-overlapping implementation task only after its scope is confirmed.
- Copilot cloud agent assignment must be explicitly started from GitHub's issue Assignees menu. Creating an issue or writing “Copilot” in its text does not itself start the agent. Cloud agent access requires an eligible paid GitHub Copilot plan; do not promise a free autonomous Copilot run.
- All agent output is untrusted until code review, authorization/RLS review, CI and relevant staging/device checks pass. No agent merges or deploys on its own.

## Owner decisions still needed (do not guess)
- TTT expansion and reminder voice/sound, recurrence, app-closed behavior and Android permission model.
- Exact Sunday teacher competition/session time and parent session format.
- Parent verification and safe parent-child messaging.
- Research question template, response source/definitions, report format/signature, and payment policy confirmation.
- Support payment route after checking applicable store/payment policies.
- Advert moderation and audience/placement rules.
- Terms/privacy language for children, messaging, recordings and notifications.
- Whether birthday congratulations apply to students only or also parents/teachers.
