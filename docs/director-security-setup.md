# Director and profile security setup

## Implemented backend

- `clinic-staff-unlock`: verifies the existing four-digit PIN and staff/Director permission before opening the Lead Desk or Director Management Centre.
- `director-security`: stores three recovery-question answer hashes in Supabase, verifies answers, resets the Director PIN, and can request the Supabase password-reset email.
- `clinic-profile-update`: updates the signed-in user's own profile fields and stores profile pictures in private Supabase Storage.
- `clinic-account`: returns a short-lived signed URL for the private profile picture.
- The security-question tables are RLS-enabled and have no grants for `anon` or `authenticated`; only trusted service-role Edge Functions can read or write the hashes.

## Device fingerprint / passkey

The client has passkey registration and unlock support, with the existing four-digit PIN as fallback. Before fingerprint unlock can work on the published app:

1. Confirm the final HTTPS app origin.
2. Enable Passkey authentication in Supabase Auth.
3. Set the relying-party ID to the final host name (without `https://`).
4. Add the exact HTTPS origin to the passkey allowed origins.
5. Test registration and unlock on the Android WebView. If that WebView does not support WebAuthn, the PIN path remains available.

Do not set the relying-party ID to a temporary preview host.

## Hosting release

The working changes are on `student-director-security-20261210`. Do not merge or publish this branch until the app build and validation checks pass. Cloudflare deployment requires the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; never place their values in source code.

## User setup after the UI is published

1. Open Profile → Director Management Centre → Security & recovery.
2. Save three different recovery questions using the current Clinic PIN.
3. Register a device passkey if Supabase passkeys and the published origin are configured.
4. Test the Director lock using the four-digit PIN, then test fingerprint unlock if supported.

Recovery answers are never stored as plain text.
