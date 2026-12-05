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

test("Paystack checkout authenticates the member and calculates packages server-side", () => {
  assert.match(initialize, /authClient\.auth\.getUser\(token\)/);
  assert.match(initialize, /PAYSTACK_SECRET_KEY/);
  assert.match(initialize, /mc_coin_wallet_settings/);
  assert.match(initialize, /Africa\/Lagos/);
  assert.match(initialize, /transaction\/initialize/);
  assert.match(initialize, /request_id/);
  assert.doesNotMatch(initialize, /SUPABASE_SERVICE_ROLE_KEY\s*\)/);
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

test("Paystack client exposes authenticated checkout and Coin Desk purchase actions", () => {
  assert.match(wallet, /functions\.invoke\("paystack-initialize"/);
  assert.match(wallet, /window\.location\.assign\(checkout\.authorization_url\)/);
  assert.match(lesson, /Buy 100 coins/);
  assert.match(lesson, /Buy 200 coins/);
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
