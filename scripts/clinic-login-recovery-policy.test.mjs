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

test("registration is phone-only and the generated Clinic Number is shown before entering the app", () => {
  assert.ok(gate.includes("registerClinicWithPhonePin"));
  assert.ok(gate.includes('placeholder="Registered phone number (required)"'));
  assert.ok(!gate.includes('placeholder="Email (optional)"'));
  assert.ok(!gate.includes("Email (optional)"));
  assert.ok(gate.includes("Email registration is not available."));
  assert.ok(gate.includes("email: \"\""));
  assert.ok(gate.includes("Your Clinic Number has been created"));
  assert.ok(gate.includes("{createdClinicId}"));
  assert.ok(gate.includes("setCreatedClinicId(result.clinic_id ?? \"\""));
  assert.ok(registerFunction.includes("phone.length < 8 || phone.length > 15"));
  assert.ok(registerFunction.includes("if (email) return json"));
  assert.ok(registerFunction.includes("p_email: null"));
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
  assert.ok(gate.includes("COUNTRY_STATE_DATA"));
  assert.ok(gate.includes("COUNTRY_STATE_LOOKUP"));
  assert.ok(gate.includes("Type to search your state or region"));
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

test("only the Director can use email/password; every other account uses phone and PIN", async () => {
  const accountFunction = await source("../supabase/functions/clinic-account/index.ts");
  const phoneLogin = await source("../supabase/functions/clinic-phone-login/index.ts");
  const googleEnroll = await source("../supabase/functions/clinic-pin-enroll/index.ts");
  assert.ok(gate.includes("loginIdentifierIsEmail"));
  assert.ok(gate.includes("supabase.auth.signInWithPassword"));
  assert.ok(gate.includes("Director password"));
  assert.ok(gate.includes("signInClinicWithPhonePin(clinicId, pin, accountId)"));
  assert.ok(gate.includes("Optional Clinic ID"));
  assert.ok(gate.includes('placeholder="Registered phone number (required)"'));
  assert.ok(!gate.includes("Continue with Google"));
  assert.ok(!gate.includes("beginClinicGoogleSignIn"));
  assert.ok(!gate.includes("verifyClinicPinAndEnroll"));
  assert.ok(phoneLogin.includes('identifier.includes("@")'));
  assert.ok(phoneLogin.includes('identity.identity_kind !== "phone_pin" && !isDirector'));
  assert.ok(phoneLogin.includes('grant.role === "director" && grant.branch_id === null'));
  assert.ok(accountFunction.includes('clinicId === "MCA01"'));
  assert.ok(accountFunction.includes('deviceIdentity.identity_kind !== "phone_pin"'));
  assert.ok(accountFunction.includes("Only the Director may use email-based sign-in"));
  assert.ok(googleEnroll.includes('clinicId === "MCA01"'));
  assert.ok(googleEnroll.includes("Google-based Clinic enrollment is reserved for the Director"));
});

test("PIN-only users get administrator-assisted recovery; Director has a separate password setup flow", () => {
  assert.ok(gate.includes("Free PIN recovery"));
  assert.ok(gate.includes("Clinic administrator must verify the account"));
  assert.ok(gate.includes("clinic-director-password-reset"));
  assert.ok(gate.includes("PASSWORD_RECOVERY"));
  assert.ok(gate.includes("updateUser({ password: newPassword })"));
  assert.ok(!gate.includes("one-time code by email"));
  assert.ok(!gate.includes("Demo inbox code"));
  assert.ok(!gate.includes("Math.random"));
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
