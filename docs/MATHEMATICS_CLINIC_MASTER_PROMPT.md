# Mathematics Clinic Master Prompt and Build Backlog

This is the persistent requirements reference compiled from the user's instructions. Treat it as the source of truth; update it as the user adds or confirms requirements. Do not claim a feature is implemented unless verified in code and tests.

## Working rules
- Build only when the user explicitly authorizes it; authorization to continue is now given.
- Keep Mathematics Clinic separate from Life House Music Competition.
- Supabase-only branch; no Vercel or Grok. Never expose the Supabase service-role key in browser/client code.
- Preserve the existing 4-digit PIN.
- Prefer coordinated implementation, verification, and a packaged WebView artifact; do not claim success without checks.

## Role-specific experience
- Student, Parent, and Teacher accounts must be visibly identified from the home page and have role-appropriate dashboards/content.
- General notifications are for everyone. Standard advert banner may be for everyone; advert-upload/submission is for parents and teachers, with admin selecting target placement/audience.
- A person may hold Parent and Teacher roles simultaneously.
- Parents can access all content their child can access. Parent and teacher counseling videos/content must differ.
- Parents and teachers have role-specific customer care/support and engagement questions during the week.

## Parent features
- Parent dashboard: linked children, leaderboard, progress reports, lessons watched/not watched and watch progress, practice/question results, competition participation/results, and coin balance.
- Parent notifications for child actions (lesson watched/time, completed questions or multiplication table and score, practice results, competition reminders, low coin balance).
- Notification actions: “Noted” marks attended/green; “Later” leaves unread/red.
- Parent can purchase coins for child.
- Parent can link multiple children; no stated maximum; different surnames allowed; guardians may be included. Parent or child can initiate linking with an app-generated code. Code alone is not proof of parentage.
- Parent-child messaging is requested; user intends additional verification by phone later. Build with appropriate child-safety controls.
- Parents can create tasks for themselves and children and mark child tasks complete/not complete to support accountability.
- Parent tasks may ask them to observe a child on a topic and then answer related research questions.

## Teacher features
- Teacher dashboard and counseling content differ from parent content.
- Teachers receive weekly engagement questions.
- Teacher competition/session is planned for Sundays, potentially at 3, 4, and 5 p.m.; exact slots require confirmation. Parent Sunday session is at 6 p.m.
- Teachers can schedule TTT/tasks and receive reminders.

## TTT and task reminders
- Students, parents, and teachers can set TTT.
- Parents can assign tasks to children and themselves; parents mark child completion.
- At scheduled time, phone should ring and clearly announce the scheduled task/time.
- Clarify recurrence, app-closed/offline behavior, and Android notification/alarm permissions before finalizing.

## Research workflow
- Research topic with up to 10 subquestions (possibly fewer), each with answer options; user has a template to provide.
- Submission fee ₦1,000. Admin can accept, decline, or request revision; requester can ask why via chat.
- Admin initiates Gemini animated-video generation, reviews it, and uploads to YouTube.
- Attach YouTube link and questions after upload; queue for admin distribution.
- Admin selects audience role(s), levels, and distribution timing.
- After 24 hours or configured period, compile response count, per-question answers/percentages, and charts.
- Report generation starts only when requester requests/downloads it. If not distributed/not ready, show “under review/please wait.”
- PDF only (not Word), with Mathematics Clinic logo, Director signature, letterhead stating research conducted by Mathematics Clinic, counts, percentages, and charts. Fee ₦2,000.
- Confirm what data source was meant if user says “Google Play” for responses.

## Other
- Support Mathematics Clinic tab: user chooses amount. Confirm compliant payment route for each target platform before implementation. Director alone edits contact address.
- Terms of Use should explain roles, parent visibility, tasks/accountability, reminders, research, support, ads, messaging, and privacy/safety limits.
- Birthday congratulations discussed; existing implementation is unverified.
- Uploaded source PDF: “40 Parents, Students, and Teachers YouTube Video Topics Solutions”; 40 topics with six suggested solutions each. It informs engagement/research topics but does not define app workflows or reporting mechanics.

## Existing project and status reference
- Repo: adeyemiadewale961-netizen/mathematics-clinic-app-chatgpt-
- Branch: supabase-only-no-grok-no-vercel
- Supabase project: mqykebttvxfwrtcyfpdf
- Existing 4-digit PIN stays.
- Project state file on branch records Tasks 1–4 (Paystack, YouTube subscription verification, competition/question bank, teacher/parent/messaging/notification/finance workflows) as complete, with CI previously green. Verify current branch head and code before relying on this status.
- Share What You Learned was previously reported to support local recording/preview/share/save; Drive upload, admin review/approval, YouTube publishing, and returning published link were not complete/verified.
- Zigzag Mathematics Clinic logo watermark across the video was requested but not implemented/verified. Do not use Life House logo.
- Support tab existence is unverified.
- Prior WebView package and Pages deployment were not verified on the user's phone.

## Open decisions
- Exact teacher Sunday slots/duration and parent session format.
- TTT expansion, repeat rules, sound/voice, app-closed/offline behavior, permissions.
- Research template and exact report data source.
- Parent verification and messaging safeguards.
- Advert moderation and targeting.
- Support payment route under current store policies.
- Terms/privacy wording for children's data, messaging, recordings, notifications.
- Birthday feature existence and desired birthday recipients.
