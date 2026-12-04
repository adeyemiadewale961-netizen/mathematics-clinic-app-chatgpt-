# Complete client-side coin mutation inventory

Status: source-code audit on the Supabase migration branch. This is not a live wallet, migration, payment, or deployment.

Primary source: `src/lib/clinic/store.ts`. The current wallet is part of the client-side Zustand store. `Person.coins`, `Person.points`, and `Data.ledger` are mutated in browser code. This inventory is the required migration checklist before any paid Question Bank access is enabled.

## Coin credits / earnings

| Event | Current rule in code | Current record | Migration requirement |
|---|---|---|---|
| Login streak | When streak is at least 4 days and not already paid today, credit configurable `streakBonus` | Balance and visit marker only; no ledger entry | Server-side once-per-user-per-day idempotency key; preserve streak calculation |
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

- `buyCoins(amount)` directly credits whatever amount the client passes. It does not verify Paystack, a transaction reference, currency, expected amount, or user ownership. It is not a valid payment operation and must be replaced.
- The Coin Desk UI explicitly says online payments are not enabled and warns users not to send money. It also contains planned monthly top-up text that must not be mistaken for a live package.
- Approved pricing decisions already recorded for the future server-controlled package settings: 100 coins for ₦100; 200 coins for ₦190; Friday promotion of 120 coins per ₦100 when enabled. These differ from the stale Coin Desk copy and must be reconciled in UI when payments are actually implemented.
- Do not add an OPay route. The approved direction is Paystack only.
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

1. Implement server-owned wallet and append-only ledger with RLS; browser may read own balance/history but cannot mutate either.
2. Implement atomic database functions for debit/credit/conversion/refund and source-record creation/update.
3. Implement server-verified Paystack top-up crediting; pricing and Friday promotion are server-controlled.
4. Migrate every event in the tables above to the same wallet service. Remove all direct client mutations of `Person.coins`.
5. Add automated tests for concurrent spending, insufficient balance, replayed requests, reward farming, duplicate payouts, refunds, staff permissions, and Paystack reference replay.
6. Only after the entire migration is reviewed and owner approval is given, apply to staging/live and deploy. No student paid solution route before that.

## Scope boundary

This inventory does not authorize changing coin values, deducting user coins, crediting balances, applying database migrations, deploying Edge Functions, or enabling payments. Preserve the existing rules unless the owner explicitly changes them.
