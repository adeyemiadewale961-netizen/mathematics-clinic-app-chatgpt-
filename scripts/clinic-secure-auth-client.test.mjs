import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const source = await readFile(
  fileURLToPath(new URL("../src/lib/auth/clinic-auth.ts", import.meta.url)),
  "utf8",
);

test("Google OAuth does not by itself grant Clinic account access", () => {
  assert.match(source, /signInWithOAuth\(\{[\s\S]*provider: "google"/);
  assert.match(source, /VITE_SUPABASE_AUTH_REDIRECT_URL/);
  assert.match(source, /prompt: "select_account"/);
  assert.match(source, /registerClinicWithGoogle/);
  assert.match(source, /verifyClinicPinAndEnroll/);
  assert.doesNotMatch(source, /sessionUserId|enterDesk\(/);
});

test("Clinic PIN is validated and sent only to the server enrollment function", () => {
  assert.match(source, /verifyClinicPinAndEnroll/);
  assert.match(source, /test\(pin\)/);
  assert.match(source, /functions\.invoke\("clinic-pin-enroll"/);
  assert.match(source, /body: \{ clinic_id: normalizedClinicId, pin \}/);
  assert.doesNotMatch(source, /console\.(log|error).*pin/i);
});

test("account loading uses the server endpoint after identity enrollment", () => {
  assert.match(source, /functions\.invoke\("clinic-account"/);
  assert.match(source, /action: "get_my_account"/);
  assert.match(source, /status === "active"/);
  assert.match(source, /status === "pending_review"/);
  assert.match(source, /status === "suspended"/);
  assert.match(source, /status === "archived"/);
});

test("secure sign-out clears the Supabase Auth identity", () => {
  assert.match(source, /supabase\.auth\.signOut\(\)/);
});

test("session restoration requires a server-verified enrolled Clinic identity", () => {
  assert.match(source, /restoreClinicSession/);
  assert.match(source, /supabase\.auth\.getSession\(\)/);
  assert.match(source, /loadVerifiedClinicAccount\(\)/);
  assert.match(source, /This device has not completed Clinic PIN verification/);
  assert.match(source, /status: "signed_out"/);
  assert.match(source, /status: "signed_in"/);
});
