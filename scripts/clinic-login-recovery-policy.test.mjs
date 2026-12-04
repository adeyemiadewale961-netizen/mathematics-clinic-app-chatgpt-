import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

async function source(path) {
  return readFile(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

const store = await source("../src/lib/clinic/store.ts");
const gate = await source("../src/components/clinic/gate.tsx");
const supabaseClient = await source("../src/lib/auth/supabase-client.ts");
const authClient = await source("../src/lib/auth/client.ts");
const app = await source("../src/components/clinic/app.tsx");

test("registration allows email-only, phone-only, or both contact methods", () => {
  assert.ok(store.includes('const email = input.email.trim().toLowerCase();'));
  assert.ok(store.includes('if (!email && !phone)'));
  assert.ok(store.includes('const phone = input.phone.trim().replace(/\\s+/g, "");'));
  assert.ok(store.includes('(email && p.email.toLowerCase() === email)'));
  assert.ok(gate.includes('required={!form.phone.trim()}'));
  assert.ok(gate.includes('required={!form.email.trim()}'));
});

test("phone is the login identifier fallback for accounts without email", () => {
  assert.ok(gate.includes("Clinic ID or phone number"));
  assert.ok(store.includes("p.phone.replace(/\\s+/g, \"\") === phoneKey"));
});

test("Clinic preview does not pretend Google or Facebook sign-in is live", () => {
  assert.ok(gate.includes("Google sign-in (not connected in this preview)"));
  assert.ok(gate.includes("disabled"));
  assert.ok(!gate.includes("Continue with Facebook"));
  assert.ok(!gate.includes("finishGoogle"));
  assert.ok(!gate.includes('enterDesk("MCS 01")'));
});

test("PIN recovery preview never generates or displays a local OTP", () => {
  assert.ok(gate.includes("Free PIN recovery"));
  assert.ok(gate.includes("one-time code by email"));
  assert.ok(gate.includes("We will not send SMS messages"));
  assert.ok(gate.includes("administrator will handle the request"));
  assert.ok(gate.includes("not connected in this preview yet"));
  assert.ok(!gate.includes("Math.random"));
  assert.ok(!gate.includes("Demo inbox code"));
});

test("the shared social sign-in helper supports Google only, not X or Facebook", () => {
  assert.ok(authClient.includes('new Set<Provider>(["google"])'));
  assert.ok(authClient.includes('providerId: "google", label: "Google"'));
  assert.ok(!authClient.includes('providerId: "twitter"'));
  assert.ok(!authClient.includes('label: "X"'));
});

test("Supabase browser client is configured to persist and refresh the Google session", () => {
  assert.ok(supabaseClient.includes("autoRefreshToken: true"));
  assert.ok(supabaseClient.includes("persistSession: true"));
  assert.ok(supabaseClient.includes('flowType: "pkce"'));
});

test("Clinic root is not yet falsely treated as switched to Supabase authentication", () => {
  assert.ok(app.includes('useClinic((s) => s.sessionUserId)'));
  assert.ok(!app.includes("useCurrentUserState"));
});
