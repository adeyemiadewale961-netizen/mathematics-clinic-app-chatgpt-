# Direct Customer Care calling (replaces request queue UX)

The student experience is direct dial: tap Call Customer Care; the server creates a ringing call immediately. The staff dashboard polls for incoming calls and can answer or decline. Answering transitions the call to `answered`; the learner and answering staff member then enter the same private WebRTC room. Both clients request microphone permission and automatically join the room. The student sees a short busy/wait message and an approved motivational/counselling film while the call is ringing. Ending the call is available to either participant.

- No student request form, queue submission, or manual join step is used in the direct-dial screen.
- Calls use WebRTC over Wi-Fi/mobile data; no GSM voice dialer is invoked.
- `CARE_STAFF_USER_IDS` is a server-only comma-separated allowlist.
- Migration `0004_care_direct_calls.sql` creates the direct-call state table.
- `/api/rtc` only authorizes a Customer Care room after a staff member has answered, and only for the caller and answering staff account.

## Important deployment limitations

The staff page must remain open for the current polling-based incoming-call alert. Silencing stops browser notification/vibration alerts. True ringing while the app is backgrounded or closed requires production Web Push setup, service-worker integration, and VAPID credentials, and Android/iOS notification permission testing. A web page cannot guarantee WhatsApp-style incoming-call ringing while fully closed without that push infrastructure. The waiting video is embedded muted because browsers block audible autoplay; the caller can turn sound on. The spoken busy/wait prompt, production ringtone loop, call billing, TURN relay, recording/consent, and Google Drive recording workflow are not yet production-complete.
