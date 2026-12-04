# Mathematics Clinic sign-in and PIN recovery requirements

Status: owner-confirmed product rules, recorded 4 December 2026.
Branch: `supabase-only-no-grok-no-vercel`.

## Confirmed sign-in rules

1. Every Clinic account has a four-digit Clinic PIN. The PIN is separate from any Google password.
2. An account with an email address signs in using its own Google account and then the Clinic PIN.
3. Supabase must keep the Google session persistent and refresh it, so a person using their own phone does not have to repeat Google sign-in every time the app opens. The Clinic PIN remains the app's additional security check when the app requires it (for example, a new device or an explicitly locked session).
4. An account without an email address signs in using its registered phone number and four-digit Clinic PIN. Do not require Google or an email address for this group.
5. Phone number is optional when the person has an email address. Phone number is required when the person has no email address. A person with an email may still provide a phone number.
6. The Clinic must not use SMS for sign-in, OTP delivery, or PIN recovery.

## Confirmed PIN recovery rules

1. PIN recovery is free. Do not deduct coins, points, money, or any other balance.
2. For an account with a registered email address, send a real, short-lived, single-use OTP to that email. The user must enter the OTP before choosing a new four-digit PIN.
3. Never generate an OTP in the browser, display it on screen, place it in a URL, or accept a client-generated code as proof.
4. Do not send an SMS OTP.
5. For an account without an email address, create an administrator-handled recovery request. An administrator verifies the account using the Clinic's approved manual checks/questions and can reset the PIN even if the person cannot answer every question. The recovery remains free.
6. Record the request and administrative action in an audit trail. Do not expose PINs, PIN hashes, OTPs, or answers to security questions in logs or ordinary admin listings.

## Source inspection findings

- `src/components/clinic/gate.tsx` previously displayed a fake Google flow that entered the seeded `MCS 01` desk, and displayed a locally generated “Demo inbox code” for PIN reset.
- The Clinic Gate displayed Facebook, while the separate shared auth helper previously supported Google and X. Neither was the agreed Clinic login flow; the shared helper has now been restricted to Google only.
- `src/lib/clinic/store.ts` accepted Clinic ID or phone plus a local PIN digest. Registration required email and made phone optional.
- `src/lib/auth/supabase-client.ts` already configures persistent Supabase sessions and automatic token refresh. However, `ClinicRoot` still trusts the local Zustand `sessionUserId`; the Supabase session is not yet the Clinic app's actual gate.
- The local Zustand store persists `sessionUserId`, remembered Clinic ID, the local roster and other data in browser local storage. This explains why the current preview can remain open on the same phone, but it is not a verified Google session or a secure cloud account.
- The central `mc_clinic_accounts` schema already allows nullable email and phone. Its current identity-link process is Director-only and requires an active centrally registered account.

## Safe implementation implications

- Keep Google OAuth and the Clinic PIN as separate steps. On a personal phone, reuse the persisted Supabase session; do not repeatedly redirect to Google when the session is still valid. Require the PIN at the agreed app-lock boundary, not as a Google password.
- For phone-only accounts, verify the phone number and PIN on a trusted server. Do not compare PINs or trust a PIN hash in browser code. Use server-side throttling, lockout and a deliberately slow PIN hash.
- Phone-only accounts still need a secure authenticated server identity for protected Clinic data. The current Director-only identity-link process does not yet provide that first-time phone/PIN enrollment. Design and test this path before switching the app root.
- For email recovery, use a real email OTP flow (for example, Supabase Auth email OTP) and only update the Clinic PIN after the server verifies the authenticated email identity and the account mapping. Do not mistake an email sign-in OTP for a completed PIN reset.
- For no-email recovery, add a private recovery-request queue and a restricted admin workflow. A request must not itself authorize a reset; the administrator records the verification outcome and performs the reset server-side.
- Keep the existing local roster and student data intact until the central register is reconciled and the Director approves the account mappings.

## Work now reflected in the preview source

- Registration now accepts email-only, phone-only, or both. It requires a phone number when email is absent, and makes the phone field optional when email is supplied.
- The sign-in identifier label now says Clinic ID or phone number, matching the existing local preview lookup.
- The fake Google/Facebook provider actions were removed from the Clinic Gate. The Google button is clearly disabled in preview until real Google OAuth and the Clinic PIN step are connected; the preview no longer opens the seeded MCS 01 account when a user clicks Google.
- The reset screen no longer generates or displays a fake OTP or changes a local PIN. It explains the free email-OTP route and administrator-handled no-email route, and clearly states that neither recovery path is connected in this preview yet.
- The shared Supabase social sign-in helper now allows Google only; X/Twitter has been removed from its supported-provider list.

## Not yet implemented / release blockers

- Real Google OAuth inside the Mathematics Clinic Gate and the post-Google Clinic PIN verification.
- Persistent Supabase session integrated into `ClinicRoot`, while preserving PIN prompts at the agreed lock boundary.
- Secure phone + PIN authentication for accounts without email.
- Real email OTP delivery, server-side OTP verification and PIN replacement.
- Private administrator recovery queue for accounts without email.
- Server-side PIN hashing, throttling, lockout and recovery audit.
- Director-approved account reconciliation and identity linking.

No migrations were applied, no Edge Functions deployed, no student records imported or changed, and no production login was switched by this work.

## Additional architecture finding from continued review

- The legacy Director-approved table `mc_clinic_identity_links` has `clinic_id` as its primary key and `user_id` as unique. That structure permits only one Supabase Auth identity per Clinic ID.
- Migration `20261204001800_clinic_pin_auth_and_recovery.sql` introduces `mc_clinic_auth_identities`, whose composite primary key permits multiple Auth users/devices to be associated with one Clinic ID while still preventing one Auth user from being assigned to multiple Clinic IDs.
- The current `clinic-account` Edge Function still reads only `mc_clinic_identity_links`. It does not yet read the new multi-device table. Therefore, the new table is only a schema foundation; it does not currently enable multiple devices.
- The existing Director-only link function creates only a legacy link. It does not verify a Clinic PIN, create a multi-device identity record, or provide phone-only enrollment.
- Before the app root is switched, the server account resolver must be updated to use the verified multi-device identity table, with a carefully controlled first-device/Director bootstrap and PIN-verified additional-device enrollment. The old table should remain as a reviewed bootstrap/audit source until every existing account has been reconciled. Do not drop it or auto-copy rows without an approved migration plan.

### Required acceptance tests before enabling multi-device sign-in

1. One approved Clinic ID can have two distinct Auth users after each device independently proves the correct four-digit Clinic PIN.
2. One Auth user cannot be linked to two Clinic IDs.
3. An unapproved, suspended, or archived Clinic account cannot enroll a device.
4. A device cannot enroll using a PIN belonging to another Clinic ID.
5. Director bootstrap actions and PIN-verified device enrollments are separately audited.
6. Revoking one device does not revoke another device or alter the Clinic account's student data.
7. The current account resolver returns the correct account for a device enrolled only in `mc_clinic_auth_identities`.
8. The legacy identity-link table remains intact until the Director approves reconciliation and cutover.


## Additional owner-confirmed security alert requirement

When another person or device repeatedly attempts to sign in to a Clinic account, the account owner should be notified so the attempts can be monitored. The alert should identify the affected Clinic ID, the time, the failed-attempt count/lockout status, and any attempted phone/email identity that Supabase has independently verified. Unverified contact details must not be presented as verified identity. Do not send SMS alerts or reveal PINs, hashes, OTPs, or full sensitive credentials.

Implementation includes a private server-side security-notification table, atomic failed-attempt + audit + notification recording, and an authenticated inbox for the already PIN-enrolled device on that Clinic ID. The account owner sees only the failed-attempt count, affected Clinic ID, lockout status, and timestamp. The attempted person's phone/email is never shown in the owner inbox. A one-tap **Report to Admin** action sends the alert to a private report queue without asking the owner to type anything. Only global Directors, Leads, and Admins can read the queue and the attempted person's verified phone number. A phone number is retained only when Supabase Auth marks it as confirmed; otherwise the admin sees that no verified phone number was available. No SMS is used. Native push/email delivery is not configured.
