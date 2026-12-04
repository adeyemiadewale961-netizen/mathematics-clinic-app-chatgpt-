import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

async function source(path) {
  return readFile(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

const links = await source("../supabase/migrations/20261204000900_clinic_identity_links.sql");
const approved = await source("../supabase/migrations/20261204001300_require_approved_clinic_account_for_link.sql");
const account = await source("../supabase/functions/clinic-account/index.ts");
const deviceIdentities = await source("../supabase/migrations/20261204001800_clinic_pin_auth_and_recovery.sql");
const linkEdge = await source("../supabase/functions/link-clinic-identity/index.ts");
const app = await source("../src/components/clinic/app.tsx");

test("a Clinic ID and a Supabase Auth user can each be linked only once", () => {
  const table = links.split("create table if not exists public.mc_clinic_identity_links (")[1]?.split(");")[0] ?? "";
  assert.match(table, /clinic_id text primary key/);
  assert.match(table, /user_id uuid not null unique references auth\.users\(id\)/);
});

test("only a global Director can link an active, approved central Clinic account", () => {
  assert.match(approved, /role = 'director' and branch_id is null/);
  assert.match(approved, /account_status = 'active'/);
  assert.match(linkEdge, /authClient\.auth\.getUser\(token\)/);
  assert.match(linkEdge, /mc_link_clinic_identity/);
});

test("the signed-in account endpoint returns only the current user's linked active account", () => {
  assert.match(account, /authClient\.auth\.getUser\(token\)/);
  assert.match(account, /\.eq\("user_id", auth\.user\.id\)/);
  assert.match(account, /account_status !== "active"/);
  assert.doesNotMatch(account, /pin_hash|pin_failed_attempts|wallet_balance|coin_balance/);
});

test("the local Clinic root remains in preview mode until secure identity integration is complete", () => {
  assert.match(app, /useClinic\(\(s\) => s\.sessionUserId\)/);
  assert.doesNotMatch(app, /get_my_account|supabase\.auth/);
});


test("multi-device identities allow several devices per Clinic ID but one Clinic ID per Auth user", () => {
  const table = deviceIdentities.split("create table if not exists public.mc_clinic_auth_identities (")[1]?.split(");")[0] ?? "";
  assert.match(table, /primary key \(clinic_id, user_id\)/);
  assert.match(table, /unique \(user_id\)/);
  assert.match(table, /identity_kind in \('google_pin', 'phone_pin'\)/);
});

test("account resolver prefers verified device identities and retains legacy compatibility", () => {
  assert.match(account, /from\("mc_clinic_auth_identities"\)/);
  assert.match(account, /from\("mc_clinic_identity_links"\)/);
  assert.match(account, /deviceIdentityError\.code !== "42P01"/);
  assert.match(account, /if \(!clinicId\)/);
  assert.match(account, /\.eq\("clinic_id", clinicId\)/);
});
