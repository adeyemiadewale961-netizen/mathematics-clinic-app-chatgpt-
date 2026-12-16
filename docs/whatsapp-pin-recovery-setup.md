# WhatsApp PIN recovery — Meta Cloud API setup

The PIN recovery workflow is already implemented in Mathematics Clinic. Until Meta credentials are added, recovery requests automatically enter the administrator queue in the Lead Desk under **PIN recovery**.

## 1. Create the Meta WhatsApp Cloud API connection

Use Meta for Developers and create an app with the WhatsApp use case. Add/verify a WhatsApp Business Platform sender and obtain:
- WhatsApp Business Account ID (WABA ID)
- Phone Number ID
- A long-lived System User access token with `whatsapp_business_messaging` permission
- Meta App Secret

Do not put any of these values in the web app or GitHub source.

## 2. Create and submit the authentication template

Create this WhatsApp message template under the WABA. It must be an **AUTHENTICATION** template with a copy-code OTP button; Meta supplies the fixed message wording.

```json
{
  "name": "clinic_pin_recovery_otp",
  "language": "en_US",
  "category": "AUTHENTICATION",
  "components": [
    { "type": "BODY", "add_security_recommendation": true },
    { "type": "FOOTER", "code_expiration_minutes": 5 },
    {
      "type": "BUTTONS",
      "buttons": [
        { "type": "OTP", "otp_type": "COPY_CODE", "text": "Copy Code" }
      ]
    }
  ]
}
```

Wait until Meta approves the template before testing live delivery. The sending function supplies the six-digit OTP as both the body and copy-code button parameter.

## 3. Add these Edge Function secrets in Supabase

Open Supabase Dashboard → Edge Functions → Secrets and add:

| Secret | Value |
| --- | --- |
| `META_WHATSAPP_ACCESS_TOKEN` | Long-lived Meta System User token |
| `META_WHATSAPP_PHONE_NUMBER_ID` | Meta Phone Number ID |
| `META_WHATSAPP_VERIFY_TOKEN` | A new random secret string you create |
| `META_APP_SECRET` | Meta App Secret |
| `META_WHATSAPP_TEMPLATE_NAME` | `clinic_pin_recovery_otp` |
| `META_WHATSAPP_TEMPLATE_LANGUAGE` | `en_US` |
| `META_GRAPH_API_VERSION` | `v27.0` |

Secrets are read only by the Supabase Edge Function. Never paste them into chat or the app's frontend settings.

## 4. Register the Meta webhook

Set the Meta webhook callback URL to:

`https://mqykebttvxfwrtcyfpdf.supabase.co/functions/v1/clinic-pin-recovery?webhook=1`

Use the exact same value you entered for `META_WHATSAPP_VERIFY_TOKEN` as the webhook Verify Token. Subscribe the WhatsApp product to the `messages` webhook field so delivery statuses reach the function.

The handler verifies Meta's `X-Hub-Signature-256` using `META_APP_SECRET`. If a delivery status reports failure, the recovery request is surfaced to global administrators in the Lead Desk.

## 5. Expected behaviour

- No Meta credentials yet: requests go directly to the administrator recovery queue.
- Meta accepts a WhatsApp authentication message: the user enters the six-digit code and chooses a new PIN.
- Meta rejects a recipient or reports delivery failure: the request appears in the administrator queue.
- OTPs expire after five minutes; no more than five incorrect code attempts are allowed.
- Requests are rate-limited; OTPs are stored only as one-way hashes.
- Administrators verify identity and set a temporary four-digit PIN. They never see the old PIN or an OTP.

Meta does not provide a dependable pre-send lookup to prove that a phone number has a WhatsApp account. The implementation therefore uses the API send response and delivery-status webhook to determine whether WhatsApp recovery can proceed.
