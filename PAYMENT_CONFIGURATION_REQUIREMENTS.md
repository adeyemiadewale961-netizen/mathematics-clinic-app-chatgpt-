# Mathematics Clinic — payment configuration requirements

This is a requirements note, not a claim that payment processing is implemented.

## Required owner workflow

- Keep the secondary OPay bank-transfer option available before Paystack credentials are configured.
- Allow the Director to paste Paystack credentials manually in a protected Director administration section.
- Restrict payment configuration to the Director, enforced on the server for every read/write operation.
- Store Paystack secret credentials only in server-side secret storage. Never expose them in browser storage, client state, the Android package, or public source.
- When Paystack is configured and verified, enable its supported payment methods.
- Preserve the secondary bank-transfer route as a fallback according to the Director's configuration.
- Record payment references and reconcile every payment before crediting coins or granting paid access.

## Current implementation status

Not implemented in this source package. The current payment UI describes Paystack card, bank transfer and USSD as placeholders. No real Paystack payment, webhook verification, Director-only secret management, or OPay fallback reconciliation is ready. Do not use this build to accept real payments.

## Required security design

1. Verify the signed-in account and Director role on the server.
2. Provide a Director-only server endpoint to save/update payment credentials.
3. Store secret keys in server-side environment/secret storage, never in client-readable database documents.
4. Verify Paystack transactions server-side and process signed webhooks idempotently.
5. Credit coins only after verified payment, using a server transaction and immutable ledger entry.
6. For OPay transfers, show the configured account details and unique payment reference; credit only after trusted reconciliation. A bank transfer notification or client screenshot is not proof of payment.
7. Audit configuration changes and payment adjustments.


## Owner-provided secondary transfer account (not yet activated in-app)

- Bank: OPay Bank
- Account number: 7060813678
- Account name: Adeyemi Adewale Oluwafemi
- Intended role: secondary/manual bank-transfer option while Paystack is not configured.
- Safety status: these details are recorded as requirements only. They are not currently displayed as an in-app payment destination, and no automatic coin credit is permitted. Before activating this option, the server must issue a unique reference per order and provide a trusted reconciliation process.

## User-interface safety correction

The Coin Desk's Card, Bank transfer, and USSD actions are now disabled and explicitly marked as not yet enabled. The previous client-side behavior could add 20 demo coins for Card/USSD without a confirmed payment; that unsafe behavior has been removed. Assignment screens now explicitly state that real-money processing is not enabled. This is a safety correction, not a payment integration.
