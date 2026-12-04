# Mathematics Clinic phone-only sign-in and recovery design

Status: design and implementation gate only. This document does not enable phone-only sign-in, create users, send messages, or change production data.

## Confirmed product requirements

- A Clinic account without an email address must be able to use its registered phone number and four-digit Clinic PIN.
- SMS must not be used for sign-in, one-time codes, PIN recovery, or security alerts.
- The four-digit PIN is compulsory, but must never be used as a Supabase password or as the only proof that someone owns a phone number.
- PIN recovery is free. A person without an email address submits a request for administrator-handled verification and reset.
- An administrator must be able to complete recovery even when the person cannot answer every recovery question.
- Recovery and administrator actions must be audited. PINs, PIN hashes, recovery secrets, and security answers must never appear in logs or admin lists.

## Required security model

A phone number is an account locator, not proof of identity. A four-digit PIN has too little entropy to be the sole remote authentication factor. A safe implementation must establish a separate trusted identity before accepting the PIN.

The recommended direction is a device-bound passkey (WebAuthn) enrolled during an in-person or otherwise Director-approved identity check:

1. An administrator verifies the person and the registered phone number using the Clinic's approved offline process.
2. The server creates a pending passkey enrollment challenge tied to that Clinic ID and a short expiry.
3. The person registers a passkey on their device. The server verifies the signed WebAuthn response and records the public credential, counter, device label, and audit event.
4. On later sign-in, the person enters their phone number and completes a fresh passkey challenge. The server resolves the Clinic account from the verified credential, not from the phone number alone.
5. Only after the passkey proof succeeds does the server ask for the four-digit Clinic PIN. The PIN is verified with a server-side password hash and rate limits.
6. A verified identity is mapped to a properly authenticated Supabase session before account data is returned. RLS must continue to protect every user-data query.

This is a proposed design, not a statement that the current Supabase project already supports this flow. The exact Supabase-compatible session issuance and RLS integration must be proven in a staging prototype before implementation. Do not create a custom JWT by exposing signing secrets to the browser or by placing a service-role key in client code.

## Recovery without SMS or email

- The user submits a recovery request using their Clinic ID or registered phone number. The response must not reveal whether an account exists.
- The request is placed in a private administrator queue with a random request ID, creation time, and non-secret status.
- A global authorised administrator checks available Clinic records and uses an approved offline identity check. The process must not depend on the user answering every question.
- A successful recovery requires an explicit administrator action, records the administrator and reason category, revokes existing device credentials/sessions, and requires new passkey enrollment and PIN setup.
- Recovery is free. Do not send SMS or display a reset code in the app.
- Apply request throttling and duplicate-request handling. Do not let repeated public requests lock the real account.

## Implementation gates

Before coding the live flow, prove in a disposable staging project:

- WebAuthn registration and assertion work in the supported Android browsers and installed Android WebView/PWA context.
- The verified passkey can establish a Supabase-compatible authenticated session without exposing privileged signing material.
- RLS identifies the correct Clinic account after session restoration and after logout.
- Lost-device recovery revokes the old credential and all sessions.
- Rate limits protect both account lookup and passkey challenges without allowing denial-of-service against a victim.
- Audit records contain no PIN, passkey private material, challenge secret, or recovery answer.

Until these gates pass, phone-only sign-in and no-email recovery must remain clearly labelled as not connected. Do not substitute phone-number-plus-PIN alone, a hard-coded shared password, client-generated OTP, or SMS OTP.
