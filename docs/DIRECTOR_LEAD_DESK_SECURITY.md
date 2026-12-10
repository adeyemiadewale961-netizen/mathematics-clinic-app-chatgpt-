# Director Lead Desk PIN security

The Director has separate credentials for the Director Centre and Lead Desk. The existing Director Centre PIN remains in the clinic account record. The Lead Desk PIN is stored in `mc_user_pin_credentials`, keyed to the authenticated Director user and the `lead_desk` scope. Changing or recovering the Lead Desk PIN does not update the Director Centre PIN, a normal member login PIN, or any other administrator's credential.

## Private recovery factor

The Director sets eight private responses from Profile → Protected access. The eight inputs are intentionally masked and have no visible question labels; the Director enters them in the previously established order. Only bcrypt hashes are stored in `mc_director_security_answers`. The private responses must never be committed to source code, logs, analytics, or chat.

Initial setup requires the current Director Centre PIN. Once configured, the private factor cannot be replaced through the setup action. A normal Lead Desk PIN change requires the current Lead Desk PIN. Recovery requires both a newly verified email OTP session and all eight private responses. The backend checks the JWT authentication method and timestamp for a recent OTP factor, enforces rate limits, and records audit events. The Lead Admin has no permission to reset the Director's Lead Desk PIN.

## Supabase email OTP template

Supabase uses the Magic Link email template for both magic links and email OTP. To send a six-digit code, the template must include `{{ .Token }}` rather than relying only on `{{ .ConfirmationURL }}`.

Example Magic Link template content:

```html
<h2>Mathematics Clinic verification code</h2>
<p>Use this one-time code to verify your identity:</p>
<p style="font-size: 28px; font-weight: bold; letter-spacing: 6px;">{{ .Token }}</p>
<p>If you did not request this code, ignore this email.</p>
```

Keep the OTP expiry short and retain Supabase rate limits. Do not include any of the eight private responses in this email.
