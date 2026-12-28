import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const initialize = readFileSync("supabase/functions/paystack-initialize/index.ts", "utf8");
const webhook = readFileSync("supabase/functions/paystack-webhook/index.ts", "utf8");
const wallet = readFileSync("src/lib/clinic/server-wallet.ts", "utf8");
const youtube = readFileSync("supabase/functions/youtube-subscription/index.ts", "utf8");
const youtubeClient = readFileSync("src/lib/clinic/youtube.ts", "utf8");
const lesson = readFileSync("src/components/clinic/learn.tsx", "utf8");
const migration = readFileSync("supabase/migrations/20261205160000_paystack_coin_topups_and_youtube_subscription_status.sql", "utf8");
const coinTopup = readFileSync("supabase/functions/coin-topup/index.ts", "utf8");
const coinBuckets = readFileSync("supabase/migrations/20261228110000_purchased_earned_coin_buckets_and_tutorial_coin_access.sql", "utf8");
const coinSpending = readFileSync("supabase/migrations/20261228150000_enforce_purchased_coin_spending_and_earned_competition_only.sql", "utf8");

test("Legacy generic coin top-up route stays disabled while the dedicated secure route handles purchases", () => {
  assert.match(initialize, /COIN_PURCHASES_DISABLED/);
  assert.match(initialize, /410/);
  assert.doesNotMatch(initialize, /transaction\/initialize/);
  assert.doesNotMatch(initialize, /PAYSTACK_SECRET_KEY/);
  assert.match(coinTopup, /transaction\/initialize/);
  assert.match(coinTopup, /transaction\/verify/);
  assert.match(coinTopup, /mc_complete_paystack_payment/);
  assert.match(coinTopup, /target_clinic_id/);
  assert.match(coinTopup, /mc_parent_child_links/);
  assert.match(coinTopup, /mc_teacher_student_links/);
  assert.match(coinTopup, /"ussd"/);
  assert.match(coinTopup, /"bank_transfer"/);
});

test("Paystack webhook validates HMAC and verifies transaction with Paystack before crediting", () => {
  assert.match(webhook, /x-paystack-signature/);
  assert.match(webhook, /HMAC.*SHA-512/);
  assert.match(webhook, /transaction\/verify/);
  assert.match(webhook, /charge\.success/);
  assert.match(webhook, /mc_complete_paystack_payment/);
  assert.match(migration, /unique\(user_id, request_id\)/);
  assert.match(migration, /unique/);
  assert.match(migration, /paystack_topup/);
  assert.match(migration, /for update/);
});

test("Coin Desk offers purchased-coin checkout and keeps earned coins separate", () => {
  assert.doesNotMatch(wallet, /paystack-initialize/);
  assert.match(lesson, /coin-topup/);
  assert.match(lesson, /buyCoinPackage/);
  assert.match(lesson, /balance\?\.purchased/);
  assert.match(lesson, /balance\?\.earned/);
  assert.match(lesson, /Purchased coins pay for teacher tutorials/);
  assert.match(coinBuckets, /purchased_balance/);
  assert.match(coinBuckets, /earned_balance/);
  assert.match(coinSpending, /competition_entry/);
  assert.match(coinSpending, /purchased_balance/);
});

test("YouTube verification checks Google OAuth scope and actual channel subscription", () => {
  assert.match(youtube, /YOUTUBE_API_KEY/);
  assert.match(youtube, /youtube\.readonly/);
  assert.match(youtube, /subscriptions/);
  assert.match(youtube, /mine/);
  assert.match(youtube, /forChannelId/);
  assert.match(youtube, /mc_youtube_subscription_status/);
  assert.match(youtube, /REMINDER_INTERVAL_MS/);
});

test("YouTube client connects Google and checks reminder on lesson entry", () => {
  assert.match(youtubeClient, /linkIdentity/);
  assert.match(youtubeClient, /connectYoutubeSubscriptionAccount/);
  assert.match(youtubeClient, /checkYoutubeSubscriptionForLesson/);
  assert.match(lesson, /checkYoutubeSubscriptionForLesson\(\)/);
  assert.match(lesson, /reminder_due/);
});
