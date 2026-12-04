import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

async function source(path) {
  return readFile(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

const migration = await source("../supabase/migrations/20261204001800_clinic_pin_auth_and_recovery.sql");
const accountFunction = await source("../supabase/functions/clinic-account/index.ts");
const linkFunction = await source("../supabase/functions/link-clinic-identity/index.ts");

test("PIN identity, recovery, audit, and throttling tables are private to the service role", () => {
  for (const table of [
    "mc_clinic_auth_identities",
    "mc_clinic_pin_recovery_requests",
    "mc_clinic_pin_security_audit",
    "mc_clinic_pin_attempt_limits",
  ]) {
    assert.ok(migration.includes(`alter table public.${table} enable row level security`), `${table} must have RLS`);
    assert.ok(migration.includes(`revoke all on public.${table} from public, anon, authenticated`), `${table} must not be client-readable`);
    assert.ok(migration.includes(`grant all on public.${table} to service_role`), `${table} must be server-managed`);
  }
});

test("recovery records contain workflow metadata but no credential or verification secrets", () => {
  const recoveryTable = migration.split("create table if not exists public.mc_clinic_pin_recovery_requests (")[1]?.split(");")[0] ?? "";
  assert.ok(recoveryTable.includes("recovery_method"));
  assert.ok(recoveryTable.includes("status"));
  assert.ok(!/pin_hash|\botp\b|security_answer|pin\s+text/i.test(recoveryTable));
});

test("PIN throttling is atomic and locks after five failures for fifteen minutes", () => {
  assert.ok(migration.includes("failed_attempts integer not null default 0 check (failed_attempts between 0 and 5)"));
  assert.ok(migration.includes("failed_attempts + 1 >= 5"));
  assert.ok(migration.includes("now() + interval '15 minutes'"));
  assert.ok(migration.includes("for update") || migration.includes("on conflict (clinic_id) do update"));
});

test("PIN security audit is append-only and inaccessible to ordinary client roles", () => {
  assert.ok(migration.includes("before update or delete on public.mc_clinic_pin_security_audit"));
  assert.ok(migration.includes("Clinic PIN security audit records are immutable"));
});

test("account lookup requires a verified Supabase Auth token and reveals no PIN material", () => {
  assert.ok(accountFunction.includes('authClient.auth.getUser(token)'));
  assert.ok(accountFunction.includes('body.action !== "get_my_account"'));
  assert.ok(!/pin_hash|pin_hash_scheme|pin_failed_attempts|pin_locked_until/.test(accountFunction));
});

test("identity linking still requires a verified Director session and approved Clinic account", () => {
  assert.ok(linkFunction.includes('authClient.auth.getUser(token)'));
  assert.ok(linkFunction.includes("mc_link_clinic_identity"));
  assert.ok(linkFunction.includes('Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")'), "the service-role key must remain server-side in the Edge Function");
  assert.ok(!linkFunction.includes("service_role_key:"), "the service-role key must never be returned in a response");
});
