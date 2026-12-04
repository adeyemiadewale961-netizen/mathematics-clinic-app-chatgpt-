import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const read = (relative) => readFile(
  fileURLToPath(new URL(relative, import.meta.url)),
  "utf8",
);

const [pinFunction, migration] = await Promise.all([
  read("../supabase/functions/clinic-pin-enroll/index.ts"),
  read("../supabase/migrations/20261204002100_clinic_security_owner_reports.sql"),
]);

test("PIN failure Edge Function call matches the four-argument SQL RPC", () => {
  assert.match(pinFunction, /rpc\("mc_clinic_record_pin_failure_with_alert"/);
  assert.match(pinFunction, /p_clinic_id:\s*clinicId/);
  assert.match(pinFunction, /p_actor_user_id:\s*auth\.user\.id/);
  assert.match(pinFunction, /p_attempted_phone:\s*attemptedContact\.phone/);
  assert.match(pinFunction, /p_attempted_phone_verified:\s*attemptedContact\.verified/);
  assert.match(migration, /function public\.mc_clinic_record_pin_failure_with_alert\([\s\S]*?p_clinic_id text,[\s\S]*?p_actor_user_id uuid,[\s\S]*?p_attempted_phone text,[\s\S]*?p_attempted_phone_verified boolean[\s\S]*?\)/);
  assert.match(migration, /grant execute on function public\.mc_clinic_record_pin_failure_with_alert\(text, uuid, text, boolean\)\s+to service_role/);
});

test("identity mismatch alerts use a separate RPC and do not invoke PIN lockout", () => {
  assert.match(pinFunction, /rpc\("mc_clinic_record_identity_mismatch_alert"/);
  const mismatchSection = pinFunction.split("mc_clinic_record_identity_mismatch_alert")[1]?.split("return json")[0] ?? "";
  assert.match(mismatchSection, /p_attempted_phone_verified/);
  assert.doesNotMatch(mismatchSection, /mc_clinic_record_pin_failure/);
  assert.match(migration, /where clinic_id = p_clinic_id[\s\S]*?attempted_user_id = p_actor_user_id[\s\S]*?interval '15 minutes'/);
  assert.match(migration, /'identity_mismatch'/);
});

test("private report RPC data remains service-role only", () => {
  assert.match(migration, /revoke all on function public\.mc_clinic_record_identity_mismatch_alert\(text, uuid, text, boolean\)\s+from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.mc_clinic_record_identity_mismatch_alert\(text, uuid, text, boolean\)\s+to service_role/);
  assert.match(migration, /revoke all on public\.mc_clinic_security_reports from public, anon, authenticated/);
});
