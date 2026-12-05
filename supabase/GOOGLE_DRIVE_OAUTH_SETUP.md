# Google Drive OAuth setup (first account)

The first production connection is restricted to `oneapp366@gmail.com`. The `google-drive-oauth` Edge Function stores the Google refresh token encrypted at rest in `mc_google_drive_connection`. OAuth secrets and the encryption key stay on the server; never put them in the APK, browser, repository, or chat.

## 1. Exact Google OAuth redirect URI

`https://mqykebttvxfwrtcyfpdf.supabase.co/functions/v1/google-drive-oauth`

In **Google Cloud Console → APIs & Services → Credentials → your Web application OAuth client → Authorized redirect URIs**, add this exact value. Do not replace or delete existing redirect URIs.

## 2. Apply the database migration

In the repository's **Actions** tab, run **Apply Google Drive OAuth database migration** on branch `supabase-only-no-grok-no-vercel`.

This workflow executes only `supabase/migrations/20261205000100_google_drive_oauth_connection.sql`; it does not run the other pending project migrations. The SQL uses `IF NOT EXISTS`, so it is safe to re-run. It applies the schema directly; a later normal migration push may also encounter this file and safely skip the already-created objects.

The workflow requires the existing GitHub Actions secret `SUPABASE_ACCESS_TOKEN`.

## 3. Add these exact Supabase Edge Function secrets

Open **Supabase Dashboard → Project → Edge Functions → Secrets** and add:

- `GOOGLE_DRIVE_CLIENT_ID` — the Web application Client ID from the downloaded Google OAuth JSON.
- `GOOGLE_DRIVE_CLIENT_SECRET` — the matching Client Secret from that same JSON.
- `GOOGLE_TOKEN_ENCRYPTION_KEY` — a base64-encoded cryptographically random 32-byte key.

Generate the encryption key in a trusted terminal with:

```bash
openssl rand -base64 32
```

Copy the generated output directly into the value field for `GOOGLE_TOKEN_ENCRYPTION_KEY`. Do not send it in chat or commit it to GitHub.

**Important:** use the `GOOGLE_DRIVE_...` names exactly. The existing `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` names are already reserved by the project's Supabase Auth Google sign-in configuration and must not be overwritten.

Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions automatically. Do not create or expose those values in the app.

## 4. Deploy the OAuth function

After the migration and all three secrets are in place, open the repository's **Actions** tab and run **Deploy Google Drive OAuth Edge Function** on branch `supabase-only-no-grok-no-vercel`.

## 5. Connect the first Google Drive account

Open this URL in a browser while signed into `oneapp366@gmail.com`:

`https://mqykebttvxfwrtcyfpdf.supabase.co/functions/v1/google-drive-oauth`

Approve the Google consent screen. The callback should confirm that the authorised account is connected. If Google does not return a refresh token, revoke the app's access in that Google Account and repeat the connection so Google can issue offline access.

## Current scope and remaining implementation

This is the secure first-account OAuth connection only. It does not yet implement Drive uploads/downloads, folder routing, quota checks, vault rotation, or connections for `twoapp366@gmail.com` and `threeapp366@gmail.com`. Those must be implemented and tested before media is stored in Drive or the app is considered production-ready.
