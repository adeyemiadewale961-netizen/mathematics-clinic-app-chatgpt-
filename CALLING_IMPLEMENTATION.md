# Mathematics Clinic calling implementation

## Customer Care — direct dial only

The approved user experience is a direct call, not a student request queue:

1. The learner opens the Customer Care menu.
2. The learner taps **Call Customer Care**.
3. The app immediately creates a direct call with status `ringing`.
4. The Customer Care staff dashboard receives the incoming call and rings.
5. Staff can answer or decline. Either participant can end an active call.
6. Once answered, the learner and staff join the private audio room for that call.

There is no student request form, queue submission, waiting-list entry, or staff
assignment step. Do not restore the old `/api/care-calls` workflow.

## Direct-call implementation

- The current client screen uses the direct-dial `care_live_calls` lifecycle.
- `migrations/0004_care_direct_calls.sql` defines the call record and statuses:
  `ringing`, `answered`, `declined`, `ended`, and `missed`.
- `supabase/functions/care-live/index.ts` is the Supabase Edge Function
  replacement for the former `/api/care-live` route. It verifies the Supabase
  access token, derives the caller identity from that token, and checks the
  server-only `CARE_STAFF_USER_IDS` allowlist for staff actions.
- The browser calls the Edge Function directly through the Supabase client.
  Call records are not exposed directly to browser database access.
- The staff dashboard currently polls while its screen is open. Reliable
  background/closed-app ringing still requires production push notifications.

## Private audio and signaling

- The app uses the existing WebRTC audio-room client with microphone permission,
  echo cancellation, noise suppression, mute/unmute, participant roster, remote
  audio playback, and cleanup on leaving.
- RTC signaling now uses `supabase/functions/rtc/index.ts`; the WebRTC client
  calls it directly through the Supabase client. The old `/api/rtc` server route
  and its TanStack server identity helper have been removed.
- Private Customer Care rooms must remain restricted to the caller and the
  staff member who answered that exact call.
- Production reliability requires HTTPS and a properly provisioned TURN
  service; public STUN alone cannot guarantee calls across all mobile networks.

## Not yet production complete

- The `care-live` and `rtc` Edge Functions are in source and the app clients are
  connected to them, but neither function has yet been deployed or tested
  against a non-production Supabase project.
- The direct-call table and RLS migration have not been applied to the live
  Supabase project. No live migration is authorized by this work.
- RTC signaling still needs Edge Function migration and client integration.
- Real-device tests on separate learner/staff accounts and networks are still
  required.
- Background push ringing, reliable TURN, missed-call lifecycle, and
  server-authoritative connected-minute billing remain outstanding.
- No Customer Care call coins are deducted yet.
- Call recording, explicit recording consent, secure Drive storage/retrieval,
  and voice anonymisation are not implemented as production features.

## Legacy migration preservation

The old `migrations/0003_customer_care_queue.sql` is retained as historical
migration history for data safety. The app's obsolete queue API and queue Edge
Function are removed; the legacy migration is not a reason to bring the queue
back. Do not drop a legacy table from any database without a separately
reviewed preservation plan and explicit approval.


## YouTube feed

The Lead Desk now reads public channel/playlist RSS through the
`youtube-feed` Supabase Edge Function. The app stores the returned video IDs
and titles in its existing local lesson state; the actual lesson videos remain
hosted on YouTube. The Edge Function has not yet been deployed or staging-tested.
