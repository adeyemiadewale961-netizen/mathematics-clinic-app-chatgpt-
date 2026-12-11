# Mathematics Clinic assignment portal — operator setup

## Portal
The standalone customer portal is published with the GitHub Pages site at:
`https://adeyemiadewale961-netizen.github.io/mathematics-clinic-app-chatgpt-/assignments/`

The portal is not linked from Android app navigation. It supports passwordless email verification for existing customers and people who do not have the Android app. Supabase may create a portal-only auth account after the email is verified. The Supabase publishable key is public by design; no secret key belongs in this page. Add the exact callback URL above to Supabase Authentication → URL Configuration → Redirect URLs.

## Supabase
Project: `mqykebttvxfwrtcyfpdf`

The assignment migrations create:
- `mc_assignment_orders` with RLS enabled; customers can read only their own orders, while authorised Clinic staff can review orders.
- `mc_assignment_service_prices` with RLS enabled.
- Teacher eligibility, interest, reviewer, refund, earnings and restricted order-audit tables. Teachers can see only anonymised, level-matched paid orders; customer/learner identity columns are not granted to ordinary authenticated users.
- Picture solution price: NGN 500 (50,000 kobo), enabled.
- Recorded video solution price: NGN 1,500 (150,000 kobo), enabled.
- Live solution: disabled until the Director sets a price and the live-service safeguards are implemented.

Deployed Edge Functions:
- `assignment-orders` — verifies the signed-in user, creates an order using the server-side configured price, and starts Paystack checkout only after the release flag is enabled.
- `assignment-admin` — Director-only pricing, teacher allow-list/revocation, private attachment preview links, order monitoring and teacher assignment controls. It verifies the global Director/lead role against the authenticated session before using the service-role client.
- `paystack-webhook` — validates Paystack's HMAC signature and independently verifies the transaction before marking an assignment order paid. Existing coin and payroll handling is preserved. Configure this combined endpoint only; do not configure a second duplicate webhook endpoint.

## Paystack configuration
Set `PAYSTACK_SECRET_KEY` as a Supabase Edge Function secret. Also set `ASSIGNMENT_CHECKOUT_ENABLED=true` only after the merchant webhook, secret, authentication, terms and full test payment have been verified. This release flag defaults to off; the backend refuses to initialize any payment while it is off. Do not put it in GitHub, the HTML page, or Android app assets. Use the same Paystack mode (test or live) for the secret and merchant dashboard.

Configure the Paystack webhook endpoint as:
`https://mqykebttvxfwrtcyfpdf.supabase.co/functions/v1/paystack-webhook`

If this exact endpoint is already configured for existing Clinic Paystack payments, do not add a duplicate. The existing webhook now routes verified assignment references (prefix `MCA-`) separately from coin payments.

## Current release boundary

The assignment portal remains fail-closed. Customer order creation, file intake, payment checkout and solution retrieval are not open. The customer endpoint refuses to store question text or accept Supabase Storage uploads. Teacher solution submission is also paused until the private Google Drive upload/review/delivery route is complete. Do not enable Paystack or advertise these services as live.

Google Drive is the intended file store for customer questions, student note photos, teacher solutions and voice notes. Supabase stores only account/order/payment/status metadata, Drive file IDs and operational audit records. The obsolete assignment Supabase Storage bucket creation has been removed from the branch migration; no fallback to Supabase Storage is permitted.

## Teacher equipment, continuity and live controls

- A lapel microphone is optional for general teacher approval, picture solutions and audio-only live lessons. It is required only for recorded-video lessons and live-video lessons, and the Director must verify it before a teacher is assigned to those video services. Audio-only live teachers may be Director-trusted and permanently paired without a lapel microphone.
- Live sessions remain manually selected by the Director. The Director can set one permanent teacher for a learner; future live bookings prefer that teacher. An override for one session requires a reason and is audit logged.
- The Director live settings record a price per 30-minute section (initial intended price ₦500), a public booking cutoff initially 22:00 WAT, and a five-minute gentle-warning preference. Preferred live booking slots are database-validated to :00 or :30 in Africa/Lagos.
- Live booking and checkout remain disabled. The schema and Director controls are not the complete live-class product. The actual one-to-one call, five-minute sound alert, same-teacher immediate extension, camera/gallery note upload and read-only Director observation still require implementation and end-to-end tests.
- Director observation is default OFF. It must be visibly disclosed and consented to by teacher/customer (and parent/guardian for a minor) before joining. It must be read-only, cannot speak or interrupt, and must not record or replay a class.

## Google Play evidence dossier

A working internal evidence dossier is maintained at `docs/GOOGLE_PLAY_POLICY_EVIDENCE_DOSSIER.md` in this branch. A PDF copy is saved in the ChatGPT Library under `/Mathematics Clinic/Google Play Review and Policy Evidence Dossier - 2026-12-11.pdf`. It is a preparation record, not a legal opinion or proof of Play approval. Re-check the live Play policies and final app behaviour before submission.

## Director trust, feedback and retention

- Live one-to-one tutoring is not automatically matched. The Director must explicitly trust a teacher in the Director Assignment Desk. Only trusted teachers can receive a live-session offer or be assigned to a live booking. Removing trust prevents new live assignments; it does not cancel an already confirmed session.
- The Director Assignment Desk has a separate automatic-content-deletion control. The database retention policy defaults to ON, with a 24-hour fallback after approval/delivery/marking. If customer feedback is submitted and the Director has enabled delete-after-feedback, the cleanup deadline moves forward to now. Turning automatic deletion OFF pauses the worker; queued items remain queued.
- Feedback is available for paid assignment orders, live sessions, recorded videos, lesson videos and lesson sections. Customer feedback text is also eligible for deletion after it has served its purpose.
- The private `assignment-retention` worker deletes the associated Drive files first, then clears question/solution/feedback text and file references from Supabase while retaining payment, status and audit metadata. It never deletes the official YouTube video or its delivered YouTube link.
- The worker is not yet deployed or scheduled. Before enabling it in production, the authorised Drive account must complete the Google Drive OAuth consent again so the stored refresh token has the full Drive scope requested by the OAuth flow (`https://www.googleapis.com/auth/drive`). The connection row must be verified. The worker also requires the private Supabase Edge Function secret `ASSIGNMENT_RETENTION_CRON_SECRET` and a scheduled POST to `/functions/v1/assignment-retention` every five minutes with the matching `x-assignment-retention-secret` header. Do not put that secret in the app or GitHub.
- Google Drive OAuth must be authorised by the intended App 1 account, not a personal or staff Drive account. The refresh token and encryption key remain server-side only.

The existing in-app audio call component requests microphone access and does not record the call. Audio-only live teachers do not need a lapel microphone. Video mode requires a Director-verified lapel microphone. The one-to-one booking and private student-note photo/camera upload flow still need their Drive-backed integration. Do not enable live booking until that flow, the manual trust controls, availability and payment checks are all verified.

