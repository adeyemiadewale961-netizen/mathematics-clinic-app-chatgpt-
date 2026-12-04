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
  assert.match(source, /Authorization/);
  assert.match(source, /Bearer\\s\+\\\(\.\+\\\)/);
});

test("account lookup is scoped to the verified user's own Director-approved link", () => {
  assert.match(source, /\.from\("mc_clinic_identity_links"\)/);
  assert.match(source, /\.eq\("user_id", auth\.user\.id\)/);
  assert.match(source, /\.from\("mc_clinic_accounts"\)/);
  assert.match(source, /\.eq\("clinic_id", link\.clinic_id\)/);
  assert.match(source, /account\.account_status !== "active"/);
});

test("active account response is an explicit profile allowlist without secrets or balances", () => {
  const selection = source.match(/\.from\("mc_clinic_accounts"\)[\\s\\S]*?\.select\("([^"]+)"\)/);
  assert.ok(selection, "account query must explicitly list returned columns");
  const columns = selection[1].split(",").map((value) => value.trim());
  assert.ok(columns.includes("clinic_id"));
  assert.ok(columns.includes("account_role"));
  assert.ok(columns.includes("full_name"));
  assert.ok(columns.includes("account_status"));
  for (const forbidden of ["pin_hash", "pin_salt", "lockout_count", "coins", "points", "wallet_balance", "staff_permissions"]) {
    assert.ok(!columns.includes(forbidden), `private field ${forbidden} must not be selected`);
  }
  const response = source.slice(source.indexOf("return json({\\n    status: \"active\""));
  assert.ok(response.includes("clinic_id: account.clinic_id"));
  assert.ok(response.includes("full_name: account.full_name"));
  assert.ok(!response.includes("pin_hash"));
  assert.ok(!response.includes("wallet_balance"));
});
