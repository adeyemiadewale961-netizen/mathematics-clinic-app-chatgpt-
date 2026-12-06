import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

async function source(path) {
  return readFile(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

const gate = await source("../src/components/clinic/gate.tsx");
const supabaseClient = await source("../src/lib/auth/supabase-client.ts");
const authClient = await source("../src/lib/auth/client.ts");
const clinicAuth = await source("../src/lib/auth/clinic-auth.ts");
const registerFunction = await source("../supabase/functions/clinic-phone-register/index.ts");
const registerMigration = await source("../supabase/migrations/20261204002500_phone_pin_self_registration.sql");
const app = await source("../src/components/clinic/app.tsx");

test("registration uses the secure Supabase phone-and-PIN service; email remains optional", () => {
  assert.ok(gate.includes("registerClinicWithPhonePin"));
  assert.ok(gate.includes('placeholder="Email (optional)"'));
  assert.ok(gate.includes('placeholder="Phone number (optional if email is provided)"'));
  assert.ok(gate.includes("Enter either a phone number or an email address."));
  assert.ok(gate.includes("birth_year: form.birthYear ?? 0"));
  assert.ok(gate.includes("birth_day: form.birthDay ?? 0"));
  assert.ok(gate.includes("birth_month: form.birthMonth ?? 0"));
  assert.ok(gate.includes("Enter a valid date of birth (day, month and year)."));
  assert.ok(registerFunction.includes("p_birth_day: Number(body.birth_day)"));
  assert.ok(registerFunction.includes("p_birth_month: Number(body.birth_month)"));
  assert.ok(registerFunction.includes("p_birth_year: Number(body.birth_year)"));
  assert.ok(gate.includes("form.pin !== confirmPin"));
  assert.ok(gate.includes("exactly 4 digits"));
  assert.ok(clinicAuth.includes('"clinic-phone-register"'));
  assert.ok(gate.includes("COUNTRY_CODES"));
  assert.ok(gate.includes("Select your country"));
  assert.ok(gate.includes('country: "Nigeria"'));
  assert.ok(registerFunction.includes("p_country: country"));
  assert.ok(registerMigration.includes("country, account_status, pin_hash"));
  assert.ok(registerMigration.includes("btrim(p_country)"));
  assert.ok(registerMigration.includes("state, country)"));
  assert.ok(registerMigration.includes("country = excluded.country"));
});

test("phone and PIN login is verified by the Supabase Edge Function, not the local demo register", () => {
  assert.ok(gate.includes("signInClinicWithPhonePin(clinicId, pin, accountId)"));
  assert.ok(clinicAuth.includes('"clinic-phone-login"'));
  assert.ok(gate.includes("activateVerifiedAccount"));
  assert.ok(gate.includes("loadVerifiedClinicWallet"));
  assert.ok(gate.includes("points: wallet.points"));
  assert.ok(gate.includes("coins: wallet.coins"));
  assert.ok(!gate.includes("existing?.coins"));
  assert.ok(gate.includes("staffGrants.length > 0 && !hasGlobalStaffGrant"));
  assert.ok(!gate.includes("const login = useClinic"));
});

test("Google sign-in uses Supabase OAuth and requires Clinic PIN verification", () => {
  assert.ok(gate.includes("Phone number"));
  assert.ok(gate.includes("4-digit PIN"));
  assert.ok(gate.includes("Optional Clinic ID"));
  assert.ok(gate.includes("signInClinicWithPhonePin(phone, pin, remembered)"));
  assert.ok(gate.includes('placeholder="Registered phone number"'));
  assert.ok(gate.includes("Continue with Google"));
  assert.ok(gate.includes("beginClinicGoogleSignIn"));
  assert.ok(gate.includes("verifyClinicPinAndEnroll"));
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

test("saved local sessions are checked against Supabase before the app opens", () => {
  assert.ok(app.includes("restoreVerifiedClinicSession"));
  assert.ok(app.includes("await restoreVerifiedClinicSession()"));
  assert.ok(app.includes('useClinic((s) => s.sessionUserId)'));
});
