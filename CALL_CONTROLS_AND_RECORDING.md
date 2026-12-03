# Customer Care call controls and recording

## Implemented in this source update
- Incoming Customer Care calls show a green answer control and a red reject control.
- Both controls respond to a tap; swiping upward from either control also activates it.
- During an active call, participants can mute/unmute their own microphone and end the call.
- The optional Record control captures a mixed audio stream from the local microphone and remote call audio where those streams are present.
- Stopping a recording creates a downloadable audio file on that device.
- The UI states the intended recording rates: students 1 coin per second; Customer Care staff free.
- The interface advises obtaining the other participant's consent before recording.

## Not yet a production-complete billing/storage implementation
The current app's coin balances and ledger are held in the client-side clinic store; this source does not yet contain an authoritative server-side wallet/ledger API. Therefore this update does **not** deduct student recording coins and must not be represented as doing so. Secure billing requires a server-owned wallet balance, atomic per-second debits (or a pre-authorised reservation with reconciliation), and protection against duplicate requests/retries. Admin exemption must be checked from the authenticated server-side staff allowlist, never from a browser-supplied role.

The recording is currently downloaded locally. Uploading recordings to the approved Google Drive storage, retention controls, and cross-device retrieval are not implemented here. The app must obtain clear consent from both participants before recording and show a visible recording indicator throughout.

## Release checks still required
- Run the full dependency install, TypeScript check and production build.
- Test tap and swipe gestures on supported Android devices.
- Test mixed local/remote audio recording on Android WebView and Chrome.
- Connect server-side wallet billing before enabling paid student recording in production.
