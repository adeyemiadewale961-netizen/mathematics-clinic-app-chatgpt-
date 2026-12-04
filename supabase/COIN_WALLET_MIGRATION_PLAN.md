# Coin wallet migration plan

Status: design and audit only. No live migration, deployment, payment, or coin grant has been performed.

## Findings from the current app

- `Person.coins` is currently held in the Zustand client store.
- `Data.ledger` is also held in that client store and is persisted locally.
- The current `buyCoins(amount)` action accepts a client-supplied amount, adds it directly to the local balance, and writes a local ledger note. It does not call Paystack or verify a transaction.
- Other coin spending and earning paths also mutate local state. They must be inventoried and migrated together; moving only solution purchases to a server wallet would create two competing balances.
- The local ledger is capped to a recent subset in some actions, so it is not a durable financial audit record.

## Required target design

1. A server-owned wallet account per authenticated user. The browser must never set a balance directly.
2. An append-only coin transaction ledger. Every entry records user, signed coin delta, reason, unique idempotency key, source reference, actor/system origin, and timestamp.
3. A database transaction/RPC that locks the wallet row, verifies sufficient balance, writes the debit ledger entry, updates the balance, and creates the matching solution access grant atomically. A retry with the same idempotency key must not debit twice.
4. Paystack top-ups must be credited only after a trusted server-side verification of the transaction reference, amount, currency, expected user, and successful status. A browser success redirect is not proof of payment.
5. Coin package pricing and promotions must be read from server-controlled settings. Preserve the approved package rules: 100 coins for ₦100; 200 coins for ₦190; Friday promotion of 120 coins per ₦100 when enabled. Do not accept the credited coin amount from the client.
6. Internal earning/spending paths (correct-answer rewards, competitions, adverts, invites, voice explanations, and other paid features) must call the same wallet service. Their existing rules must be preserved after a complete inventory.
7. Staff adjustments require role checks, a reason, and an immutable audit record. Students may read their own balance and ledger but may not write either.
8. Written and video solution purchases must use the same atomic debit-and-grant operation, while retaining their separate approval/release rules.

## Safe implementation order

- Completed the source inventory in `supabase/COIN_MUTATION_INVENTORY.md`; use it as the checklist for migrating every credit, debit, refund, payout, and reward.
- Define the canonical ledger event types and idempotency strategy.
- Added a reviewed, not-applied wallet foundation migration: `20261204000700_coin_wallet_foundation.sql`. It creates server-owned wallet balances, an append-only idempotent ledger, own-balance/history read policies, Director-controlled package/promotion settings, and a service-role-only atomic posting function. It does not verify Paystack by itself and does not import balances from local browser state.
- Add trusted Edge Functions for Paystack verification and wallet operations.
- Migrate every app coin action to those functions and remove client-side balance mutation.
- Add tests for duplicate callbacks, concurrent purchases, insufficient balance, unauthorized changes, refunds/reversals, and solution-grant atomicity.
- Only after review and separate owner approval should the migration or Edge Functions be applied to the live Supabase project.

## Explicit safety boundary

Until the full wallet is migrated, do not charge students for written/video solutions and do not create paid solution access grants. Local demo balances are not authoritative funds and must not be treated as proof of payment.


## Detailed coin and points mutation inventory (current client store audit)

The following behaviors were found in `src/lib/clinic/store.ts`. These are current prototype behaviors, not verified server-side transactions.

### Coin debits / paid actions

- Competition entry and re-entry: debits the configured fee; writes a local ledger entry.
- Daily practice: 20 coins; writes a local ledger entry.
- Assignment filing: debits the coin fee when `pay === "coins"`; writes a local ledger entry. Cash/NGN/USD submissions also exist and are not Paystack-verified in this store.
- Naming a teacher: 300 coins; writes a local ledger entry.
- Requesting a voice explanation: 300 coins; writes a local ledger entry.
- Teacher video vote: 10 coins; writes a local ledger entry and updates the local vote list.
- Voice upload request for an approved clip: 10 coins; debits locally but does not write a ledger entry.
- Voice chat message: 5 coins; debits locally but does not write a ledger entry.
- Paid advert placement: 30 coins; writes a local ledger entry.
- Research filing: 20 coins plus an audio-related coin amount; debits locally but does not write a ledger entry.
- Question Bank written/video solution purchase: not yet connected; must use the same atomic server wallet operation.

### Coin credits / rewards

- Login streak bonus: configured streak bonus from the fourth consecutive day; credits locally but does not write a ledger entry.
- Correct-answer reward: 1 coin on every fifth correct answer; writes a local ledger entry together with 10 points.
- Teacher assignment share: first confirmed teacher receives 40% of a coin-paid assignment pot; up to ten further correct teachers share 2% each. Credits and local ledger entries are written. The intended tax/payout handling needs its own explicit accounting design and must not silently alter the user's approved split.
- Invite reward: 10 coins after the invited learner is recorded as having watched three lessons; credits locally but does not write a ledger entry. The current counter is advanced by a desk action, so the trusted server must verify the qualifying lesson events rather than accept a browser claim.
- Lesson watched: 4 coins and 5 points; credits locally and writes a local ledger entry. The trusted service must verify the lesson completion event and prevent replay/farming.
- Points conversion: 1,000 points converts to the configured coin yield (default UI text says 50); debits points and credits coins locally with a local ledger entry. The points balance also needs server authority and a transaction record.
- Assignment refund: eligible coin-paid assignment can return its original charge plus voice coins; currently credits locally without a ledger entry. Refund eligibility and idempotency must be checked server-side.
- Login, invite, voice-upload and research paths show why migrating only the obvious purchase buttons would leave balances inconsistent.

### Points-only changes that affect later coin conversion

- Correct answers award 10 points.
- Finishing a general paper awards a rank-based points bonus.
- Watching a lesson awards 5 points.
- Points conversion spends 1,000 points to issue coins.
- These point changes must be migrated alongside the wallet or a student could manipulate points in the browser and convert them into coins.

### Administrative and accounting paths needing separate treatment

- Salary preparation currently only displays a message and does not execute a verified payout.
- Assignment cash submissions mention a monthly Paystack payout split, but this local store does not prove collection, reconciliation, or payout.
- Staff fee settings and other configuration currently live in client state. Coin prices, reward rates, caps, and eligibility rules must be server-controlled and auditable.

### Migration rule

Do not leave any of the above coin/points mutations active as authoritative local balance changes once the server wallet goes live. Migrate all of them in a coordinated release, or explicitly disable the affected action until its server-side implementation is ready. Seed/demo balances must be distinguished from real purchased or earned funds; do not import demo values as cash-backed balances.
