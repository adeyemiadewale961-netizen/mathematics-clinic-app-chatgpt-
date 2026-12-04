# Practice screen migration plan

Status: source inspection and implementation planning, 4 Dec 2026. The secure server practice endpoint and typed browser helpers are staged on the `supabase-only-no-grok-no-vercel` branch. The live React practice flow is still local-only. No production migrations or Edge Functions have been applied or deployed.

## Verified current behaviour

- `PracticeSetup` in `src/components/clinic/learn.tsx` calls the Zustand `startSession("drill", level, 10)` action.
- `SessionScreen` reads questions from the local store, calls the local `answer(choice)` action, compares the selected choice against `question.correct`, and reveals correctness immediately.
- `ReviewScreen` calculates the score again from local answers and local question keys.
- The store persists local people, practice sessions, points, and coin-related data. It is not a verified Supabase identity/session.
- The new `startServerPractice` and `submitServerPracticeAnswer` helpers call the `practice-session` Edge Function. That function requires a verified Supabase Auth bearer token and an active student Clinic account linked by the Director.
- The existing PIN login does not establish a Supabase Auth session. Therefore, the new helpers cannot yet serve existing PIN-only users.

## Safe integration requirements

1. Do not call the server practice helper from the current local-PIN screen until the user has a verified Supabase Auth session and an active Director-approved Clinic identity link.
2. Do not silently convert the local PIN digest into a Supabase password or create/link Auth users based only on a Clinic ID, name, email, or phone.
3. Keep the current local practice path visibly separate as a preview/legacy path during the transition. Never mix local question correctness or local score with a server-owned attempt.
4. A server-owned attempt must use the server-returned question list as its source of truth. The UI must not look up the same question in the local bank to reveal its answer.
5. Submit each selected option to the server. Treat the server response as authoritative for correctness and score. Disable duplicate taps while a request is pending; still rely on server idempotency for network retries.
6. Do not award coins, points, competition standings, or prizes from the browser response. Those rewards require their own server-side, idempotent transaction rules.
7. Do not use the existing local review screen for a server attempt. Build a distinct server review model that displays only the results the server explicitly returns.
8. For competition/exam modes, do not expose per-question correctness during the sitting. Keep immediate feedback limited to the practice mode the owner intends, and apply server-enforced attempt/rate limits before public rollout.

## Required account transition before the live switch

- Agree and implement the intended sign-in flow: verified provider identity (for example Google) plus the Clinic's PIN/app-lock step, or another explicitly approved flow. Do not guess that a four-digit PIN is a Google password.
- Reconcile the legacy register and Clinic IDs from an authoritative, Director-approved source.
- Enrol credentials through a trusted server-side process using a suitable slow password-hashing algorithm and server-side throttling/lockout.
- Link each Supabase Auth UUID to the canonical Clinic ID through the Director-only audited link function.
- Confirm the student account is active before allowing practice.
- Migrate wallets and historical scores separately; do not trust locally persisted coin/point balances as opening balances.

## Implementation sequence after identity transition

A. Add a dedicated server-practice screen state containing the server attempt ID, returned question payloads, cursor, pending submission state, and server responses.

B. Add a separate server practice setup path that is available only when Supabase Auth and the active student identity are confirmed. Keep legacy local practice clearly labelled until the transition is complete.

C. On answer, send only attempt ID, question ID, and selected option. Never send user ID, claimed correctness, or score from the browser.

D. Persist only non-sensitive display state locally if needed for refresh recovery; the server remains authoritative for attempt ownership, answer history, completion, and score.

E. Add tests for unauthenticated access, unlinked identities, inactive/non-student accounts, invalid choices, cross-user attempt access, duplicate submissions, completed attempts, and no local reward mutation.

F. Run the full CI suite and review migration SQL before any deployment. Production migration, Edge Function deployment, account import, and app release each require explicit owner approval.

## Current release gate

**Not ready for production practice.** The server foundation is staged, but the app's active practice setup, session, review, local PIN identity, and local reward logic are not yet integrated with the server-owned attempt model. This is intentional: switching only the Begin button would create split-brain scoring and risk existing learner records.
