# Google Drive OAuth setup (first account)

The `google-drive-oauth` Edge Function is the OAuth start and callback endpoint. It stores the refresh token encrypted at rest in `mc_google_drive_connection`. The encryption key and OAuth client secret must remain Supabase Edge Function secrets; never put them in the APK, browser, repository, or chat.

## Exact Google OAuth redirect URI

`https://mqykebttvxfwrtcyfpdf.supabase.co/functions/v1/google-drive-oauth`

Add this exact value under **Google Cloud Console → APIs & Services → Credentials → your Web application OAuth client → Authorized redirect URIs**. Do not replace or delete any existing redirect URI.

## Supabase Edge Function secrets

After the migration is applied and the function is deployed, set:

- `GOOGLE_DRIVE_CLIENT_ID`: the Web application Client ID from the downloaded JSON.
- `GOOGLE_DRIVE_CLIENT_SECRET`: the matching Client Secret from that same JSON.
- `GOOGLE_TOKEN_ENCRYPTION_KEY`: a base64-encoded cryptographically random 32-byte key.

Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions automatically. Never copy the service-role key into the app or chat.

## Start connection

Open the deployed function URL in a browser while signed into the intended Google account. It redirects to Google's consent screen. After consent, Google returns to the same function URL and the function confirms the connected account.

The current implementation connects one Google account only and accepts only `oneapp366@gmail.com` for this first connection. It does not yet implement Drive uploads/downloads, folder routing, quota checks, vault rotation, or the other two accounts. Those are subsequent steps and must be tested before production use.
