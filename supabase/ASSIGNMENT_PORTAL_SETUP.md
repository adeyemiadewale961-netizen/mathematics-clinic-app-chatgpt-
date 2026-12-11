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
- `assignment-admin` — Director-only pricing, teacher allow-list/revocation and teacher assignment controls. It verifies the Director role against the authenticated session before using the service-role client.
- `paystack-webhook` — validates Paystack's HMAC signature and independently verifies the transaction before marking an assignment order paid. Existing coin and payroll handling is preserved. Configure this combined endpoint only; do not configure a second duplicate webhook endpoint.

## Paystack configuration
Set `PAYSTACK_SECRET_KEY` as a Supabase Edge Function secret. Also set `ASSIGNMENT_CHECKOUT_ENABLED=true` only after the merchant webhook, secret, authentication, terms and full test payment have been verified. This release flag defaults to off; the backend refuses to initialize any payment while it is off. Do not put it in GitHub, the HTML page, or Android app assets. Use the same Paystack mode (test or live) for the secret and merchant dashboard.

Configure the Paystack webhook endpoint as:
`https://mqykebttvxfwrtcyfpdf.supabase.co/functions/v1/paystack-webhook`

If this exact endpoint is already configured for existing Clinic Paystack payments, do not add a duplicate. The existing webhook now routes verified assignment references (prefix `MCA-`) separately from coin payments.

## Current boundary
The portal now supports email-verified standalone accounts, text-based one-question orders, private question photo/PDF uploads (up to five files, 10 MB each), server-side order pricing, checkout initialization and server-verified payment status. Private uploads are stored in a non-public Supabase bucket with owner-folder RLS; they are not public links. The app has a student/parent order-history area but deliberately has no external payment button. Teacher allocation, customer delivery/player integration, Drive/YouTube processing, refunds, live sessions and teacher payouts remain later work. Do not advertise those later-phase capabilities as available. Do not publish this portal or take live payments until Paystack secret presence, webhook delivery, customer login, and the end-to-end test are confirmed.
