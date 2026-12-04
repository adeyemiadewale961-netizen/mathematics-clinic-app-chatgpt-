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
- Added `20261204000800_points_wallet_foundation.sql`: server-owned points accounts and append-only points ledger, owner-only reads, service-role-only points posting, and an atomic points-to-coins conversion that reads the approved default conversion of 1,000 points to 50 coins from server-controlled settings. Existing browser points are not imported. This is still review-only and is not connected to the app.

- Added a Director-verified identity bridge foundation: `20261204000900_clinic_identity_links.sql` and `supabase/functions/link-clinic-identity/index.ts`. A global Director can link a verified legacy Clinic ID to an existing Supabase Auth UUID; the database enforces uniqueness and records an audit entry. This is a prerequisite for safely associating old Clinic accounts with server-owned wallets. It deliberately does not import local coins or points, and it is not deployed.
- The identity bridge must be followed by a one-time Director-led account reconciliation. Do not let users claim a Clinic ID from the browser or infer a link from matching names, phone numbers, or email addresses.
- Added `src/lib/clinic/server-wallet.ts` with typed browser wrappers for reading the authenticated user's server coin balance/history and requesting a written/video solution purchase. It deliberately sends no user ID or coin amount; Supabase Auth supplies the bearer token and the Edge Function determines the price. This is an integration adapter only: legacy Clinic-ID sessions are not yet mapped to Supabase sessions, and no current coin UI has been switched to this API.

- Added `20261204001100_atomic_solution_access_purchase.sql` and the authenticated `solution-access` Edge Function. A signed-in learner can request a written or video solution purchase; the database transaction validates the independent approval/release rules, uses the server-side cost, debits the server-owned coin wallet, writes the immutable ledger row, and creates the matching grant atomically. Existing grants are not charged again and purchase references are idempotent. Written-solution price is intentionally NULL until the Director configures it; video price is read from the saved video record. Zero-cost videos grant access without creating an invalid zero-delta ledger row. This is source-only and not deployed; the UI is not connected yet.
- Add trusted Edge Functions for Paystack verification and wallet operations.
- Migrate every app coin action to those functions and remove client-side balance mutation.
- Add tests for duplicate callbacks, concurrent purchases, insufficient balance, unauthorized changes, refunds/reversals, and solution-grant atomicity.
- Added database-level automated tests using PGlite for the coin and points wallet foundations: atomic debit/credit, insufficient balance, idempotent replay, mismatched-key rejection, points conversion, client privilege denial, and append-only ledger behavior. Extended the same test suite to cover paid written/video solution purchases, one-time grants, exact coin debits, and the written release gate. Added a separate test for Director-only identity linking, uniqueness, and immutable audit records. These tests are source-only until the repository validation workflow completes.
- Only after review and separate owner approval should the migration or Edge Functions be applied to the live Supabase project.

## Explicit safety boundary

Until the full wallet is migrated, do not charge students for written/video solutions and do not create paid solution access grants. Local demo balances are not authoritative funds and must not be treated as proof of payment.
