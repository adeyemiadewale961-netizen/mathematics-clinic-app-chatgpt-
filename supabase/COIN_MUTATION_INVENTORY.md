# Complete client-side coin mutation inventory

Status: source-code audit on the Supabase migration branch. This is not a live wallet, migration, payment, or deployment.

Primary source: `src/lib/clinic/store.ts`. The current wallet is part of the client-side Zustand store. `Person.coins`, `Person.points`, and `Data.ledger` are mutated in browser code. This inventory is the required migration checklist before any paid Question Bank access is enabled.

## Coin credits / earnings

| Event | Current rule in code | Current record | Migration requirement |
|---|---|---|---|
| Correct answer | +10 points per correct answer; +1 coin each fifth correct answer (based on current attempt history) | Ledger records points and coin amount; attempt history is truncated to 300 rows | Server must verify answer and attempt; idempotent per attempt; preserve fifth-correct rule using a durable lifetime count (not the truncated browser array) |
| Competition completion | Points bonus based on rank: `max(5, 90 - min(rank - 1, 6) * 12)`; no coin credit | Points-only ledger entry; rank currently uses local/demo field scores | Server-owned result/rank calculation; do not turn points into coins |
| Login streak | From the 4th consecutive login, configurable streak bonus once per day | Balance and visit marker only; no ledger entry; date calculation currently uses UTC | Server-calculated consecutive-day streak in Africa/Lagos time; unique daily reward and append-only ledger entry |
| Assignment solution payout | For coin-paid question, first approved correct teacher receives floor(40% of question coin pot); next up to 10 receive floor(2%) each; clinic retains remainder. Tax is noted as 10% at month-end | Teacher coin credits are ledgered; tax is not deducted in this action | Atomic payout, capped recipients, no duplicate payout, separate tax liability/accounting and clinic share |
| Invite reward | Inviter gets 10 coins when staff marks the invitee's third lesson | Balance changes; no ledger entry | Server verifies invitee identity and 3 qualifying lessons; one reward per invitation |
| Lesson watched | +4 coins and +5 points | Ledger entry | Server verifies qualifying lesson completion; prevent repeated client calls from farming rewards |
| Points conversion | Deduct 1,000 points and credit configurable `pointsPerCoins` (seed default 50) | Ledger entry records both coin and point deltas | Atomic conversion, server-controlled rate, idempotency |

## Coin debits / spending

| Event | Current rule in code | Current record | Migration requirement |
|---|---|---|---|
| Competition entry | Configurable `entryCoins` (seed 10); re-entry after first failure uses `reentryCoins` (seed 10); subsequent eligible re-entry may be free | Ledger entry | Server validates competition stage/eligibility and charges once per entry |
| Daily practice | 20 coins once per user per practice day | Ledger entry | Unique user/day charge record and atomic start |
| Assignment filing | Question charge is 100 coins when paid in coins; voice: 10 coins up to 60 seconds, 30 coins above 60 seconds | Ledger entry for total coin debit | Preserve separate question/voice components; enforce server-side fee settings and submission idempotency |
| Assignment refund | Returns question charge plus voice coins; desk-only, blocked for multi-question snaps or after a solution is filed | Local balance credit only; no ledger entry | Atomic refund + submission state change; idempotent, with a compensating ledger entry |
| Research submission | 20 coin-equivalent base plus `max(1, round(audioFee / 50))` when audio is attached | Local balance debit only; no ledger entry | Preserve current fee formula; atomic debit + research record and durable ledger entry |
| Name a teacher | 300 coins | Ledger entry | Debit and teacher assignment in one transaction |
| Request voice explanation | 300 coins | Ledger entry | Debit and request creation atomically |
| Teacher video vote | 10 coins; teacher/lead only; one vote per clip | Ledger entry | Enforce role, uniqueness, and debit atomically |
| Voice upload request | 10 coins | Balance debit only; no ledger entry | Debit and request update atomically |
| Voice chat message | 5 coins when a voice attachment is included | Balance debit only; no ledger entry | Debit and message creation atomically |
| Invite reward | Inviter receives 10 coins when staff marks the invitee's third lesson | Balance credit only; no ledger entry | Verify three qualifying lessons server-side; credit inviter once and record ledger event |
| Advert placement | 30 coins for paid placement; unpaid request costs zero | Ledger entry for paid placement | Debit and advert booking atomically; preserve paid/unpaid distinction |
| Research submission | 20 coin-equivalent base plus `max(1, round(audioFee / 50))` when audio is attached | Balance debit, but no ledger entry | Clarify and preserve current fee formula; debit and research submission atomically |

## Top-ups and external payment

- The unsafe `buyCoins(amount)` browser credit has been changed to fail closed: it no longer changes a balance and tells the user purchases are unavailable until verified Paystack payments are connected. No Paystack credit endpoint exists yet.
- The Coin Desk copy now accurately says payments are disabled, identifies Paystack as the only approved provider, and displays the approved coin packages rather than obsolete weekly/monthly/term plans. It labels the displayed balance as a local preview balance.
- Approved pricing for future server-controlled packages: 100 coins for ₦100; 200 coins for ₦190; Friday promotion of 120 coins per ₦100 when enabled. The promotion remains off by default.
- Do not add an OPay route. The approved direction is Paystack only.
- Customer Care voice-call screens mention a student usage rate, but the UI explicitly says student coin deduction is not activated. Treat this as an unimplemented future charge, not an active fee.
- A successful browser redirect is not proof of payment. Credit only after trusted server-side Paystack verification of reference, status, amount, currency, and expected user.

## Other financial rules that need accounting treatment

- Assignment filing can be paid in NGN, USD, or coins. USD assignment fee is $3. Cash payouts are currently described as a 40/40/20 split recorded for monthly Paystack payout; the 10% teacher tax is deducted at month-end. Coin-funded assignment split is first teacher 40%, next up to 10 teachers 2% each, clinic 40%. The code currently credits teachers before tax and only describes tax in a note.
- Coin refunds are allowed only under existing restrictions: not for multi-question snaps; not after any solution is filed; refund action is desk-only. Coin refunds return the question amount plus voice coins. Cash refunds are only marked for manual Paystack handling. These restrictions must be enforced on the server and audited.
- Daily practice, competition entry, adverts, assignments, voice services, research, votes, naming, invitations, lesson rewards and points conversion must all use one canonical wallet. Do not migrate only one feature while leaving client-side balance mutation active.
- Some actions mutate balances without matching ledger entries (login streak, invite reward, voice upload request, voice chat, research). Existing ledger is truncated to 200 entries in several actions and is not a durable audit ledger.

## Required server ledger event catalogue

Suggested event types to map the existing behavior without changing business rules:
`paystack_topup`, `lesson_reward`, `streak_reward`, `correct_answer_reward`, `points_conversion`, `invite_reward`, `competition_entry`, `competition_reentry`, `daily_practice`, `assignment_question_fee`, `assignment_voice_fee`, `assignment_teacher_payout`, `assignment_refund`, `teacher_naming`, `voice_explanation_request`, `video_vote`, `video_upload_voice_request`, `chat_voice_message`, `advert_placement`, `research_submission`, `admin_adjustment`, `reversal`.

Each financial event needs a unique idempotency key, user/actor identity, signed coin delta, event type, source record, timestamp, and optional metadata. Never delete or overwrite ledger history; corrections use compensating reversal entries.

## Safe migration sequence

0. Establish trusted identity first. The Director-verified Clinic ID to Supabase Auth mapping foundation is in `20261204000900_clinic_identity_links.sql` with `supabase/functions/link-clinic-identity/index.ts`. It is source-only and not deployed. A verified account-reconciliation process is still required; do not self-claim Clinic IDs or import local balances.
1. Implement server-owned wallet and append-only ledger with RLS; browser may read own balance/history but cannot mutate either.
2. Implement atomic database functions for debit/credit/conversion/refund and source-record creation/update.
3. Implement server-verified Paystack top-up crediting; pricing and Friday promotion are server-controlled.
4. Migrate every event in the tables above to the same wallet service. Remove all direct client mutations of `Person.coins`.
5. Add automated tests for concurrent spending, insufficient balance, replayed requests, reward farming, duplicate payouts, refunds, staff permissions, and Paystack reference replay.
6. Only after the entire migration is reviewed and owner approval is given, apply to staging/live and deploy. No student paid solution route before that.

## Scope boundary

This inventory does not authorize changing coin values, deducting user coins, crediting balances, applying database migrations, deploying Edge Functions, or enabling payments. Preserve the existing rules unless the owner explicitly changes them. Apart from disabling the arbitrary browser top-up, the app still contains local preview balance mutations; it is not ready for a production wallet connection.


## Follow-up verification: identity and UI integration (4 Dec 2026)

A fresh source review confirms the following are still **not completed**:

- `src/components/clinic/gate.tsx` still authenticates through the local Zustand `login` action. Its Google/Facebook buttons are preview interactions and do not call Supabase Auth. Registration and PIN reset are also local/demo flows.
- `src/components/clinic/app.tsx` still decides whether a learner is signed in from the local `sessionUserId` field. The app root does not use `useCurrentUserState` to gate access.
- `src/lib/clinic/server-wallet.ts` is present, but the Coin Desk and other screens do not call it. The local store remains the active UI state source.
- `mc_clinic_identity_links` and `link-clinic-identity` are source-only foundations. The migration is not applied, no Director reconciliation screen/process has run, and no actual Clinic ID-to-Auth account links have been verified.
- The current client `Person.coins` and `Person.points` remain local preview values. No local balance should be imported into the new server wallet without a verified, Director-approved reconciliation.

Therefore it would be unsafe to switch the visible balance or any debit to the server wallet yet: the existing sign-in does not establish the Supabase user identity needed by RLS and the Edge Functions. Required order: (1) migrate the Gate to real Supabase Auth while preserving the intended Clinic ID/PIN experience through a secure account-recovery/linking flow; (2) Director-only identity reconciliation; (3) make the app root depend on the verified Supabase session and mapped Clinic identity; (4) connect balance/history UI; (5) migrate each listed coin event to server-authoritative transactions; (6) remove local balance mutations after all event paths have server replacements. Until then, keep paid solution purchases and Paystack disabled.

## Identity-link client helper (4 Dec 2026)

Added `src/lib/auth/clinic-identity.ts` with two client operations: `getLinkedClinicIdentity()` reads only the authenticated user's own RLS-protected Clinic ID link; `linkClinicIdentity()` invokes the trusted `link-clinic-identity` Edge Function and sends no role assertion or balance data. The Edge Function and migration remain source-only, so these helpers cannot be used against a live project until the separately approved migration and function deployment occur. No Gate, app-root, or Coin Desk integration has been made yet. This is a safe client-side building block, not completion of authentication or account reconciliation.
