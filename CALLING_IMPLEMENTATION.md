# Mathematics Clinic calling implementation

## Implemented in this source update

- Replaced the former microphone-only meter in `CallScreen` with a real WebRTC audio-room client.
- Added microphone permission handling, echo cancellation, noise suppression, mute/unmute, participant roster, remote audio playback, leave/cleanup behavior, and connection-state display.
- Reused the project's existing `P2PRoom` negotiation/recovery implementation and extended it to publish microphone tracks and receive remote audio tracks.
- Added `/api/rtc` authenticated signaling handlers backed by PostgreSQL tables in `migrations/0002_rtc_signaling.sql`.
- The signaling relay validates room IDs, requires authenticated server identity, enforces room membership before forwarding signals, caps rooms at eight participants, expires stale membership, and deletes old signaling messages.
- The browser obtains its participant ID from a server function protected by the existing authentication middleware. It does not send a client-invented identity to the relay.
- Customer Care's old button is deliberately not allowed to connect callers to a shared public room. The Care screen states that the staffed/private queue is not yet connected and that no coins will be deducted.

## Required before live deployment

1. Configure the app's real Better Auth sign-in (`VITE_AUTH_ENABLED` and the required auth secrets/providers) so `authConfigured` is true. The relay intentionally returns 503 when secure account authentication is not configured; the shared development identity is not safe for calls.
2. Deploy with a persistent shared PostgreSQL database using `DATABASE_URL`. The migration runner must apply `0002_rtc_signaling.sql`. The in-memory PGlite preview is not a multi-user production signaling store.
3. Serve the app over HTTPS. Browser microphone access requires a secure context (localhost is the development exception).
4. Configure a TURN provider for reliable calls across restrictive mobile networks/NATs. The existing P2P client currently uses public STUN by default; STUN alone cannot guarantee connectivity on every carrier/network. TURN credentials must be issued securely and must not be committed as permanent secrets in the APK/source.
5. Test two or more separate signed-in devices, background/foreground transitions, permission denial, weak mobile data, and room capacity before announcing the feature.

## Not represented as completed

- Customer Care's private one-to-one staffed queue, call acceptance/ringing, missed-call handling, and 10-coins-per-minute billing.
- Call recording, explicit recording consent, encrypted recording storage, Drive upload, and the proposed 100-coin retrieval charge.
- Voice anonymisation/voice changing.
- TURN service provisioning and production credentials.

No coins are deducted by the new Audio class feature. Do not describe the Customer Care call charge as active until billing and the private queue are implemented and tested.

## Customer Care request queue (source update 2026-12-02)

The app now has a separate Customer Care queue API at `/api/care-calls`. Signed-in learners can create one active request, inspect their own recent requests, and cancel a request only while it is waiting. Queue staff can inspect pending/assigned requests and assign or complete their own assignments. Configure `CARE_STAFF_USER_IDS` on the server as a comma-separated list of Better Auth user IDs. This is deliberately server-only; client-supplied roles are never trusted.

Migration: `migrations/0003_customer_care_queue.sql`.

The queue does not yet connect the learner to a private audio room, start the billable timer, or deduct coins. No coins are deducted while waiting. Do not advertise paid live support as operational until private-room membership is tied to the accepted queue record and 10-coins-per-minute billing is enforced transactionally on the server.

Deployment note: set `CARE_STAFF_USER_IDS` in the server environment to the comma-separated Better Auth user IDs of Customer Care operators. Do not put this variable in any `VITE_` client-exposed environment setting. If unset, no account can use staff queue actions. The queue migration is applied by the project's normal migration process.

## Customer Care staff dashboard update (2026-12-02)

The Customer Care screen now detects staff status from the authenticated server response and renders a staff-only queue dashboard. It polls the protected `/api/care-calls` endpoint every eight seconds, lists active requests, shows learner account ID, topic, request time and status, and lets the assigned staff account accept a queued request or mark its assigned request complete. The server remains authoritative: the browser cannot grant itself staff status, and the API only permits assignment/completion for user IDs in the server-only `CARE_STAFF_USER_IDS` allowlist.

Deployment requirement: set `CARE_STAFF_USER_IDS` on the server to a comma-separated list of authenticated staff user IDs. Do not use a `VITE_` variable or expose this list to the browser. Apply migration `0003_customer_care_queue.sql` before enabling the endpoint.

Important boundary: accepting a queue item only assigns it to the staff member. It does not yet create a private WebRTC session, start a call timer, deduct coins, or record audio. Those are separate production steps and must not be represented as active until implemented and tested.


## Private Customer Care call connection update (2026-12-02)

- Added a deterministic private room identifier derived from the server-created Customer Care request UUID (`care-<request UUID>`).
- Added `care-room.ts` validation and tests so malformed private room identifiers are rejected.
- `/api/rtc` now checks every private-room join and signal request against the active assigned queue record. Only the learner who created the request and the staff user assigned to that request can join or exchange WebRTC signaling. A generic signed-in account cannot join a private Care room by guessing its room name.
- The Customer Care screen now lets the assigned learner join the private room and lets the assigned staff operator open the same private room from the staff queue. Both sides use the existing WebRTC audio path (microphone audio over mobile data/Wi-Fi; no GSM airtime).
- Removed the client-side coin-balance gate from queue entry because waiting is free and server-side connected-minute billing is not yet implemented. The UI explicitly says live billing is not active.

### Still required before production Customer Care calls

- Configure secure production authentication, persistent PostgreSQL migrations, HTTPS, and TURN credentials.
- Run real-device tests with the learner and assigned staff on separate accounts and networks.
- Add a server-authoritative call lifecycle and 10-coins-per-connected-minute billing with transactional balance reservation/deduction and low-balance handling. No charge is currently made.
- Add a reliable call-end signal so ending a queue request terminates an already-established peer-to-peer media session immediately.
- Add missed-call/decline handling, recording consent, recording storage and retrieval, and any requested voice anonymisation.
