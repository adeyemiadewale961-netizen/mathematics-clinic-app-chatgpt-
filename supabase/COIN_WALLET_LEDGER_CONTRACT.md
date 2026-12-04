# Coin wallet ledger contract

Status: design contract only. This document does not create tables, alter balances, apply migrations, call Paystack, or deploy code.

## Purpose

Define one auditable vocabulary for every coin and points movement before the server wallet is implemented. All balances must eventually be derived from server-controlled records. Browser state is display/cache only and is never authoritative.

## Canonical ledger event types

### Coin credits
- `paystack_topup`: credited only after server-side Paystack verification.
- `correct_answer_reward`: reward for a server-verified qualifying answer.
- `lesson_completion_reward`: reward after a server-verified lesson completion.
- `login_streak_reward`: once per qualifying streak milestone and user/date.
- `invite_reward`: only after the invited learner's qualifying lesson events are verified.
- `teacher_assignment_share`: earned teacher share after assignment payment and correctness/eligibility checks.
- `assignment_refund`: refund of a previously captured eligible debit.
- `points_conversion_credit`: coins issued in the same transaction that debits eligible points.
- `director_adjustment_credit`: exceptional Director-authorized correction with mandatory reason and audit record.

### Coin debits
- `competition_entry`: entry or re-entry charge.
- `daily_practice`: practice session charge.
- `assignment_filing`: coin-paid assignment filing.
- `teacher_naming`: naming a teacher.
- `voice_explanation_request`: request for a voice explanation.
- `teacher_video_vote`: paid vote.
- `voice_upload_request`: approved voice upload request.
- `voice_chat_message`: paid voice chat message.
- `advert_placement`: paid advert placement.
- `research_filing`: research filing and any separately itemized audio charge.
- `solution_purchase`: written or video solution purchase, only when the corresponding access grant is created atomically.
- `points_conversion_debit`: points conversion's coin-side counterpart must be recorded with the points debit in one database transaction.
- `director_adjustment_debit`: exceptional Director-authorized correction with mandatory reason and audit record.

### Non-balance events
- `payment_pending`, `payment_failed`, `payment_reversed`, `refund_rejected`, and `payout_prepared` are payment/accounting events, not coin credits. They must not increase spendable coins by themselves.

## Required ledger fields

Each posted entry must contain:
- immutable transaction ID;
- wallet owner/user ID;
- signed integer coin delta (positive credit, negative debit);
- canonical event type;
- source system and source reference;
- unique idempotency key;
- actor type (`user`, `staff`, or `system`) and actor ID when applicable;
- server timestamp;
- structured metadata that contains no PIN, password, secret, full payment-card data, or unnecessary personal data.

A posted entry is never edited or deleted. Corrections use a new compensating entry that references the original transaction and records the reason.

## Idempotency rules

1. Every business action creates its idempotency key on the trusted server or validates a server-issued action token. Do not trust a browser-generated key as the sole authorization check.
2. Enforce a database unique constraint on the key within its defined scope (at minimum wallet + operation type, or a globally unique operation ID).
3. Repeating the same request returns the original outcome and does not post a second debit or credit.
4. A reused key with different user, amount, currency, event type, or source reference must be rejected as a conflict and audited.
5. Paystack reference is unique and tied to the expected user and server-priced package. Verify amount, currency (NGN), status, and reference with Paystack from a trusted server before crediting.
6. Concurrent debits lock the wallet row and check sufficient balance inside the same database transaction that writes the ledger entry and updates the balance.
7. Refunds reference the original debit, cannot exceed its refundable amount, and are idempotent. A refund must not be credited twice.
8. Points conversion locks both points and wallet records and records both sides atomically; no partial conversion is allowed.

## Atomic business operations

- A paid solution purchase must debit coins and create the matching access grant in one database transaction. If either fails, neither is committed.
- A Paystack top-up must create the verified payment record and wallet credit atomically after successful server-side verification.
- An assignment refund must validate the original assignment charge, eligibility, and previous refunds before posting a compensating credit.
- A teacher share must be calculated from verified payment and assignment outcomes; the ledger must preserve the user's approved Nigeria split and tax rules without inventing a payout.
- Points awards and coin rewards must originate from verified server-side events, not client claims or replayable button taps.

## Authorization boundaries

- Students may read only their own balance and ledger.
- Students cannot insert, update, or delete wallet, ledger, points, or payment records.
- Branch staff may only perform explicitly delegated actions within their assigned active branch; no global wallet or cross-branch access is inferred from a role name alone.
- Director adjustments require an explicit global Director grant, a reason, and an immutable audit record.
- Service-role credentials stay server-side and are never exposed through Vite/client environment variables.

## Rollout sequence

1. Review this event vocabulary against the complete mutation inventory.
2. Inspect the existing wallet migration source and verify its schema, constraints, grants, RLS, and atomic posting function before relying on it.
3. Implement server-side wallet and points RPCs with concurrency and idempotency tests.
4. Implement Paystack verification using server-controlled package prices and expected user identity.
5. Migrate every client mutation in one coordinated release; disable any action not yet migrated.
6. Reconcile prototype/demo balances separately. Never import local demo balances as purchased or earned funds.
7. Run staging tests and obtain explicit owner approval before applying migrations or deploying.

## Required tests before launch

- duplicate request with same key posts once;
- same key with altered payload is rejected;
- concurrent spends cannot overdraw;
- insufficient balance leaves no ledger entry or access grant;
- successful solution purchase creates one debit and one grant atomically;
- failed solution grant rolls back the debit;
- invalid, mismatched, failed, or repeated Paystack references do not credit coins;
- valid Paystack reference credits exactly the server-priced package once;
- refund cannot exceed the original eligible debit and cannot repeat;
- points conversion debits points and credits coins atomically;
- branch-scoped staff cannot read or change another branch's financial records;
- students cannot write wallet or ledger records directly.
