# Mathematics Clinic — Google Play review and policy evidence dossier

**Working draft · 11 December 2026 · Internal preparation only**

This dossier records the actual product behaviour and evidence Mathematics Clinic must prepare before a public Google Play submission. It is not a legal opinion, does not guarantee approval, and must be checked against the then-current Google Play Console declarations and policy text before submission. Do not claim a control is implemented until it is built, tested and enabled.

## 1. Product purpose and service boundaries

Mathematics Clinic is an education service for mathematics learning, practice, assignments, parent-supported learning and one-to-one tutoring. Live tutoring is not an open teacher marketplace. The Director manually selects and trusts each teacher permitted to deliver live classes.

The customer Android app and the standalone website may have different payment routes. Any paid digital service in the Play-distributed Android app must use the payment method required by the current Google Play payments policy unless a documented exception or enrolled programme applies. Do not direct Play-distributed Android customers to Paystack as a workaround. Non-Android website checkout can use the supported web payment route. Confirm the exact classification of each service before launch.

## 2. Teacher equipment and approval

- Every teacher must own and use a working lapel microphone.
- Teacher applicant declares microphone ownership in the teacher workspace.
- The Director physically checks/verifies the equipment in the Director desk.
- Teacher approval is blocked until the microphone is declared and Director-verified.
- Live trust is separate from ordinary teacher eligibility; only Director-trusted, approved and microphone-verified teachers may be selected for live sessions.
- Keep evidence of the equipment requirement in the teacher agreement and onboarding screen.

**Evidence to prepare:** screenshot of the teacher declaration, Director verification record, teacher terms acceptance, and a short internal equipment checklist. Avoid collecting unnecessary photos or device data.

## 3. Manual live teacher selection and permanent pairing

- Live requests must never be automatically distributed to all teachers.
- The Director chooses a specific teacher from the approved and trusted list for each live request.
- A learner may have one active permanent teacher assignment. The Director can create, change or end it.
- The system should prefer that permanent teacher for future live bookings.
- If the Director assigns a different teacher for one session, require a reason and retain an audit record.
- Revoking live trust prevents new live assignments. Existing confirmed sessions require an explicit Director decision; do not silently cancel them.

**Evidence to prepare:** Director desk screenshots showing trusted status, student-teacher pairing, override reason, and audit trail.

## 4. Live session length, booking grid, price and end warnings

- A live section is exactly 30 minutes.
- Start times must be on the hour or half-hour in West Africa Time (Africa/Lagos).
- Public booking cutoff initially defaults to 10:00 p.m. WAT; Director may change the cutoff.
- Price is configurable by the Director in 30-minute units. Initial intended launch price: ₦500 per 30 minutes. The price displayed at checkout is authoritative.
- Five minutes before a section ends, the app should play a gentle, non-disruptive warning.
- A customer may continue immediately in another 30-minute unit only if the same teacher is available and the customer agrees to the displayed price. No new teacher should be substituted silently.
- Never take payment before teacher availability and the applicable booking/payment route are confirmed.

**Evidence to prepare:** tests for 00/30-minute slots, cutoff enforcement, five-minute warning, same-teacher availability, price calculation and failed/abandoned booking behaviour.

## 5. Live-class supervision and privacy

Mathematics Clinic intends to provide a read-only Director observation facility for quality assurance, safeguarding and academic integrity.

- The observer may see and hear the live class but cannot speak, interrupt or take control.
- Observation must be visibly disclosed to the teacher and customer before the session. For a minor, the required parent/guardian notice and consent must also be obtained.
- The observer must be identifiable in the session UI. Do not make this a hidden or secret CCTV feature.
- Live classes must not be recorded, stored or replayed. The observer feature is live observation only.
- If required notice or consent is absent, observation must not join the class.
- Explain the purpose: improve teaching quality, check that mathematics is being taught accurately, safeguard learners, and protect the integrity of Mathematics Clinic.
- Collect only the data needed to run the live call. Do not retain audio/video streams.

**Evidence to prepare:** screenshots of the pre-session notice and consent, observer identity indicator, read-only permission test, no-recording/no-replay test, and privacy-policy wording. Obtain legal review of the final wording and child-safeguarding process before release.

## 6. Student microphone, camera and note attachments

- Student microphone is used for the live one-to-one class, with permission requested when needed.
- Student can choose an existing picture from the phone or open the camera to photograph handwritten notes.
- The student can send notes at any time during the session; the teacher is not forced to open them immediately. The teacher can open and inspect them when ready.
- Preserve original image quality and legibility. Do not silently downsample, recompress or crop handwriting.
- Store private originals in the approved Clinic Google Drive account. Supabase should store file IDs and minimal metadata, not file bytes.
- Picture-based solutions remain private and must never be published to YouTube. Only the recorded-video solution service uses a YouTube link.

**Evidence to prepare:** Android camera/gallery permission flows, original-quality upload/download comparison, private Drive access controls, teacher preview, and proof that picture solutions are never sent to YouTube.

## 7. Assignment delivery, feedback and temporary deletion

- Payment receipt and service completion are separate states. A verified charge is internally marked paid; the customer sees **Pending** until the purchased service is delivered.
- Recorded-video assignment service completes when the official YouTube link is delivered.
- Picture solution completes when the private solution is delivered to the customer.
- Live service completes when the session is completed.
- Each assignment, recorded video, lesson and lesson section should have a typed feedback area.
- After approval/delivery, temporary question/solution files and their text are eligible for deletion from Clinic Google Drive and Supabase after feedback is received, or after the 24-hour fallback if no feedback arrives.
- The Director can pause automatic deletion.
- The customer should save a delivered copy to their own phone. The Clinic cannot silently retrieve a deleted local file from a customer's phone; the customer must voluntarily upload/send it again if a new copy is needed.
- Delete Drive originals first and clear Supabase content/file references only after Drive deletion succeeds. Retain only the minimum payment, service status, timestamps and audit metadata required for business, dispute and legal records.
- Confirm whether financial/legal retention obligations require keeping any records longer before production.

**Evidence to prepare:** deletion worker logs, Drive deletion verification, Supabase purge tests, pause/resume tests, 24-hour fallback test, and proof that customer-delivered copies remain accessible after source cleanup.

## 8. Payment, refunds and customer status

- Do not charge before an eligible teacher/time is confirmed for live sessions.
- For Android, use the policy-required Google Play billing flow for paid digital services unless a confirmed exception applies.
- For the standalone non-Android website, use the approved web payment route.
- Do not mislabel a paid transaction as unpaid merely because the service is still pending.
- Display clear price, service duration, cancellation/reschedule and refund terms before purchase.
- Preserve provider transaction references and audit data without keeping unnecessary question or solution content.

**Evidence to prepare:** platform-specific checkout tests, verified payment webhooks, refund/cancellation tests, and screenshots of the pre-purchase price and pending/delivered status.

## 9. Google Play submission materials to prepare

- Accurate app description and feature screenshots.
- Privacy policy URL and in-app privacy notice.
- Data Safety form matching actual SDKs and actual data flows.
- Permission explanations for microphone, camera/photos and notifications, shown at the point of use.
- Child/parent safeguarding, age suitability and guardian-consent process.
- Teacher terms and customer terms with lapel microphone, live observation and no-recording disclosures.
- Live observation consent screenshots and test evidence.
- Billing classification for each paid service and proof of the correct Android and web payment paths.
- Account deletion and data deletion process, including retained legal/financial records.
- Reviewer access instructions and a stable test account if requested by Play Console.
- Store listing claims must match the shipped build. Do not claim live observation, no recording, teacher verification, automated deletion or working payment until each is implemented and tested.

## 10. Open implementation gates — not yet release-ready

The following must be completed and verified before enabling live bookings or assignment checkout:

1. Apply and validate the branch migrations in a controlled release migration.
2. Complete Google Drive OAuth using the intended Clinic account with deletion scope and verify the stored connection.
3. Deploy and schedule the private Drive-first retention worker with a backend-only cron secret.
4. Complete Drive-only intake, teacher upload, Director preview, customer delivery and safe cleanup.
5. Complete live booking creation, teacher availability, manual Director assignment, customer confirmation and payment sequencing.
6. Complete live call audio/video transport, student microphone permission, note camera/gallery uploads and teacher note viewing.
7. Complete five-minute warning and same-teacher extension flow.
8. Complete visible, consent-based read-only Director observation with no recording or replay.
9. Complete teacher lapel-microphone declaration and Director verification in the actual registration/approval workflow.
10. Complete permanent student-teacher assignment UI, audit trail and override reason.
11. Complete end-to-end tests on Android, standalone web, parent/learner accounts and Director account.
12. Pass all required CI checks: `typecheck`, `check:auth`, `test`, `lint`, `build:web`.
13. Re-check current Google Play policies and have the final privacy/terms text reviewed before submission.

**Release rule:** keep live booking and assignment checkout disabled until the above gates are complete. This dossier is a preparation record, not proof of Play approval.
