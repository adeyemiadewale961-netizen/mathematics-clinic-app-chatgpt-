import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

async function source(path) {
  return readFile(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

const fn = await source("../supabase/functions/clinic-pin-enroll/index.ts");
const migration = await source("../supabase/migrations/20261204001900_clinic_pin_google_device_enrollment.sql");

test("device enrollment requires a verified Google identity and existing Clinic PIN", () => {
  assert.match(fn, /authClient\.auth\.getUser\(token\)/);
  assert.match(fn, /providers\.includes\("google"\)/);
  assert.match(fn, /auth\.user\.email_confirmed_at/);
  assert.match(fn, /bcrypt\.compare\(pin, account\.pin_hash\)/);\n  assert.doesNotMatch(fn, /Google-based Clinic enrollment is reserved for the Director/);\n  assert.doesNotMatch(fn, /account\.email\.trim\(\)\.toLowerCase\(\) !== auth\.user\.email\.trim\(\)\.toLowerCase\(\)/);
});

test("first PIN setup requires the existing Director-approved identity link", () => {
  assert.match(fn, /from\("mc_clinic_identity_links"\)/);
  assert.match(fn, /\.eq\("user_id", auth\.user\.id\)/);
  assert.match(fn, /The Director must approve the first device/);
  assert.match(fn, /\.is\("pin_hash", null\)/);
});

test("PINs are hashed and verified only on the server with bcrypt", () => {
  assert.match(fn, /bcrypt\.hash\(pin, 12\)/);
  assert.match(fn, /bcrypt\.compare\(pin,/);
  assert.doesNotMatch(fn, /console\.(log|error).*pin/i);
});

test("failed attempts use the atomic lockout RPC and successful attempts clear it", () => {
  assert.match(fn, /mc_clinic_record_pin_failure/);
  assert.match(fn, /mc_clinic_clear_pin_failures/);
  assert.match(fn, /15 minutes/);
});

test("device identity is linked only after PIN verification and audited", () => {
  assert.match(fn, /mc_clinic_enroll_device_identity/);
  assert.match(migration, /insert into public\.mc_clinic_auth_identities/);
  assert.match(migration, /insert into public\.mc_clinic_pin_security_audit/);
  assert.match(migration, /grant execute on function public\.mc_clinic_enroll_device_identity/);
  assert.match(fn, /identity_kind: "google_pin"/);
  assert.match(fn, /pin_enrollment_completed/);
  assert.match(fn, /device_enrolled/);
  assert.match(migration, /one database transaction|one transaction/i);
  assert.match(migration, /pin_verification_failed/);
  assert.match(migration, /pin_enrollment_completed/);
  assert.match(migration, /device_enrolled/);
});

test("the endpoint never returns PIN hashes or verification material", () => {
  assert.doesNotMatch(fn, /return json\(\{[^}]*pin_hash/s);
  assert.doesNotMatch(fn, /return json\([^\n]*(pin_hash|hash)/i);
});
