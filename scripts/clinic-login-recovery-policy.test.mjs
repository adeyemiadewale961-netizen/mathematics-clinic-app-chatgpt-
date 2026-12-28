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
const recoveryFunction = await source("../supabase/functions/clinic-email-security/index.ts");
const profile = await source("../src/components/clinic/social.tsx");

test("phone-PIN registration remains phone-only while verified Google registration can omit phone and PIN", () => {
  assert.ok(gate.includes("registerClinicWithPhonePin"));
  assert.ok(gate.includes('placeholder={googleSignupRequired ? "Phone number (optional)" : "Registered phone number (required)"}'));
  assert.ok(gate.includes("required={!googleSignupRequired}"));
  assert.ok(gate.includes("registerClinicWithGoogle"));
  assert.ok(gate.includes("Sign up with Google"));
  assert.ok(clinicAuth.includes("google_create: true"));
  assert.ok(!gate.includes('placeholder="Email (optional)"'));
  assert.ok(!gate.includes("Email (optional)"));
  assert.ok(gate.includes("Email registration is not available."));
  assert.ok(gate.includes("email: \"\""));
  assert.ok(gate.includes("Your Clinic Number has been created"));
  assert.ok(gate.includes("{createdClinicId}"));
  assert.ok(gate.includes("setCreatedClinicId(result.clinic_id ?? \"\""));
  assert.ok(registerFunction.includes("phone.length < 8 || phone.length > 15"));
  assert.ok(registerFunction.includes("if (email) return json"));
  assert.ok(registerFunction.includes("p_email: googleCreate ? email : null"));
  assert.ok(registerFunction.includes("email_confirmed_at"));
  assert.ok(registerFunction.includes('providers.includes("google")'));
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

test("phone-and-PIN sign-in and Google account linking follow the current Clinic access policy", async () => {
  const accountFunction = await source("../supabase/functions/clinic-account/index.ts");
  const phoneLogin = await source("../supabase/functions/clinic-phone-login/index.ts");
  const googleEnroll = await source("../supabase/functions/clinic-pin-enroll/index.ts");
  assert.ok(gate.includes("signInClinicWithPhonePin(clinicId, pin, accountId)"));
  assert.ok(gate.includes("beginClinicGoogleSignIn"));
  assert.ok(gate.includes("verifyClinicPinAndEnroll"));
  assert.ok(gate.includes("Sign in with Google"));
  assert.ok(!gate.includes("supabase.auth.signInWithPassword"));
  assert.ok(phoneLogin.includes('identifier.includes("@")'));
  assert.ok(phoneLogin.includes('identity.identity_kind !== "phone_pin" && !isDirector'));
  assert.ok(phoneLogin.includes('grant.role === "director" && grant.branch_id === null'));
  assert.ok(accountFunction.includes('clinicId === "MCA01"'));
  assert.ok(googleEnroll.includes('providers.includes("google")'));
  assert.ok(googleEnroll.includes("bcrypt.compare(pin, account.pin_hash)"));
  assert.ok(!googleEnroll.includes("Google-based Clinic enrollment is reserved for the Director"));
});

test("PIN recovery uses verified profile email OTP and never sends existing PINs", () => {
  assert.ok(gate.includes("Forgot your Clinic PIN?"));
  assert.ok(gate.includes("one-time email code"));
  assert.ok(gate.includes("verifyClinicPinRecoveryOtp"));
  assert.ok(gate.includes("resetClinicPinAfterEmailOtp"));
  assert.ok(gate.includes("requestClinicPinRecoveryAdminHelp"));
  assert.ok(clinicAuth.includes("startClinicPinRecovery"));
  assert.ok(clinicAuth.includes('action: "recovery_start"'));
  assert.ok(clinicAuth.includes('action: "recovery_verify"'));
  assert.ok(clinicAuth.includes('action: "recovery_reset"'));
  assert.ok(recoveryFunction.includes("RESEND_API_KEY"));
  assert.ok(recoveryFunction.includes("profile_email_start"));
  assert.ok(recoveryFunction.includes("profile_email_verify"));
  assert.ok(recoveryFunction.includes("recovery_start"));
  assert.ok(recoveryFunction.includes("recovery_verify"));
  assert.ok(recoveryFunction.includes("recovery_reset"));
  assert.ok(recoveryFunction.includes("bcrypt.hash(newPin, 12)"));
  assert.ok(profile.includes("Current login PIN"));
  assert.ok(profile.includes("profile_email_start"));
  assert.ok(profile.includes("profile_email_verify"));
  assert.ok(!gate.includes("WhatsApp code"));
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
