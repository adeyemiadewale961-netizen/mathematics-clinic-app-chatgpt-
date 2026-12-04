import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

async function source(path) {
  return readFile(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

const migration = await source("../supabase/migrations/20261204002000_clinic_security_login_alerts.sql");
const enroll = await source("../supabase/functions/clinic-pin-enroll/index.ts");
const inbox = await source("../supabase/functions/clinic-security-notifications/index.ts");

test("failed PIN attempts create private owner security alerts and audit records transactionally", () => {
  assert.match(migration, /create table if not exists public\.mc_clinic_security_notifications/);
  assert.match(migration, /mc_clinic_record_pin_failure_with_alert/);
  assert.match(migration, /mc_clinic_record_pin_failure\(p_clinic_id\)/);
  assert.match(migration, /insert into public\.mc_clinic_pin_security_audit/);
  assert.match(migration, /insert into public\.mc_clinic_security_notifications/);
  assert.match(migration, /grant execute on function public\.mc_clinic_record_pin_failure_with_alert[\s\S]*to service_role/);
});

test("attempted contact details are masked and only a verified phone is recorded", () => {
  assert.match(enroll, /maskPhone\(auth\.user\.phone_confirmed_at \? auth\.user\.phone : null\)/);
  assert.match(enroll, /maskEmail\(auth\.user\.email\)/);\n  assert.match(enroll, /account\.email\.trim\(\)\.toLowerCase\(\) !== auth\.user\.email\.trim\(\)\.toLowerCase\(\)[\\s\\S]*?mc_clinic_record_pin_failure_with_alert/);
  assert.match(enroll, /slice\(0, 3\).*slice\(-3\)/s);
  assert.doesNotMatch(enroll, /p_attempted_phone_masked:\s*auth\.user\.phone\s*,/);
});

test("only a PIN-enrolled identity can read its own Clinic security inbox", () => {
  assert.match(inbox, /authClient\.auth\.getUser\(token\)/);
  assert.match(inbox, /from\("mc_clinic_auth_identities"\)/);
  assert.match(inbox, /\.eq\("user_id", auth\.user\.id\)/);
  assert.match(inbox, /\.eq\("clinic_id", identity\.clinic_id\)/);
  assert.match(inbox, /attempted_phone_masked, attempted_email_masked/);
  assert.match(inbox, /Cache-Control.*no-store/);
});
