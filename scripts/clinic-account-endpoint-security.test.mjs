import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const sourceUrl = new URL("../supabase/functions/clinic-account/index.ts", import.meta.url);
const source = await readFile(fileURLToPath(sourceUrl), "utf8");

test("Clinic account endpoint verifies Supabase Auth before processing account requests", () => {
  const auth = source.indexOf("authClient.auth.getUser(token)");
  const body = source.indexOf("request.json()");
  assert.ok(auth >= 0, "the bearer token must be verified with Supabase Auth");
  assert.ok(body > auth, "request actions must not be processed before authentication");
  assert.ok(source.includes("Authorization"));
  assert.ok(source.includes("Bearer"));
});

test("account lookup is scoped to the verified user's own PIN-verified device identity", () => {
  assert.ok(source.includes('.from("mc_clinic_auth_identities")'));
  assert.ok(source.includes('.eq("user_id", auth.user.id)'));
  assert.ok(!source.includes('.from("mc_clinic_identity_links")'), "legacy Director links must not bypass PIN verification");
  assert.ok(source.includes('.from("mc_clinic_accounts")'));
  assert.ok(source.includes('.eq("clinic_id", clinicId)'));
  assert.ok(source.includes('account.account_status !== "active"'));
});

test("active account response is an explicit profile allowlist without secrets or balances", () => {
  const start = source.indexOf('.from("mc_clinic_accounts")');
  const end = source.indexOf(".eq(\"clinic_id\", clinicId)", start);
  const query = source.slice(start, end);
  const selectStart = query.indexOf('.select("');
  assert.ok(selectStart >= 0, "account query must explicitly list returned columns");
  const valueStart = selectStart + '.select("'.length;
  const valueEnd = query.indexOf('"', valueStart);
  const columns = query.slice(valueStart, valueEnd).split(",").map((value) => value.trim());
  for (const required of ["clinic_id", "account_role", "full_name", "account_status"]) {
    assert.ok(columns.includes(required), `required field ${required} must be selected`);
  }
  for (const forbidden of ["pin_hash", "pin_salt", "lockout_count", "coins", "points", "wallet_balance", "staff_permissions"]) {
    assert.ok(!columns.includes(forbidden), `private field ${forbidden} must not be selected`);
  }
  const responseStart = source.indexOf('status: "active",', end);
  const response = source.slice(responseStart);
  assert.ok(response.includes("clinic_id: account.clinic_id"));
  assert.ok(response.includes("full_name: account.full_name"));
  assert.ok(!response.includes("pin_hash"));
  assert.ok(!response.includes("wallet_balance"));
});
