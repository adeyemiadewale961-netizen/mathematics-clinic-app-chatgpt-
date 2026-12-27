# Mathematics Clinic LiveKit classroom

## What this changes
- Replaces the four-viewer direct phone-to-phone WebRTC room with LiveKit Cloud SFU transport.
- Keeps the existing phone production canvas, processed microphone audio, and local recording.
- Uses eight-digit room codes and authenticated Mathematics Clinic accounts.
- Issues host tokens only to authorised Clinic administrators.
- Issues audience tokens with `canPublish: false` and `canPublishData: false`. Students cannot unmute themselves or publish microphone audio.
- Does not change the existing OBS-to-YouTube workflow.

## Required LiveKit project secrets
Configure these as Supabase Edge Function secrets for project `mqykebttvxfwrtcyfpdf`:
- `LIVEKIT_URL`: the project's secure WebSocket URL (usually `wss://...`)
- `LIVEKIT_API_KEY`
- `LIVEKIT_API_SECRET`

Never put the API secret in browser code, GitHub source, or a message.

## Free-plan reality
LiveKit Build currently allows 100 concurrent end-user/agent connections project-wide, 5,000 WebRTC participant-minutes, and 50 GB downstream transfer per month. The 100-connection ceiling includes the host and any other concurrent rooms in the same project. Allowances reset monthly and are hard caps on Build. A larger audience requires a paid LiveKit tier or self-hosted media infrastructure with its own compute and bandwidth costs.

## Setup status
The application code can be built before a LiveKit account exists. Live streaming remains disabled until the three secrets above are configured. The frontend loads the pinned LiveKit browser SDK from esm.sh; the signing secret remains exclusively in the Supabase Edge Function.
