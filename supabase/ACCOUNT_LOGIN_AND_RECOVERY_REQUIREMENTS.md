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
