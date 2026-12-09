import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

async function source(path) {
  return readFile(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

const login = await source("../supabase/functions/clinic-phone-login/index.ts");
const register = await source("../supabase/functions/clinic-phone-register/index.ts");
const migration = await source("../supabase/migrations/20261206013000_clinic_auth_request_rate_limits.sql");

test("phone PIN login rate-limits each identifier and each available network address", () => {
  assert.match(login, /phone_login_identifier", identifierKey, 10, 900/);
  assert.match(login, /phone_login_ip", ip, 60, 900/);
  assert.match(login, /status: 429|}, 429/);
});

test("registration rate-limits contact identifiers and network addresses", () => {
  assert.match(register, /phone_registration_identifier", phone, 3, 3600/);
  assert.match(register, /phone_registration_ip", ip, 10, 3600/);
  assert.match(register, /}, 429/);
});

test("rate-limit keys are HMACed with the server-only service-role secret", () => {
  for (const sourceText of [login, register]) {
    assert.match(sourceText, /SUPABASE_SERVICE_ROLE_KEY/);
    assert.match(sourceText, /name: "HMAC", hash: "SHA-256"/);
    assert.match(sourceText, /crypto\.subtle\.sign\("HMAC"/);
    assert.doesNotMatch(sourceText, /from\("mc_auth_request_limits"\)/);
  }
});

test("database rate-limit state is private and RPC execution is service-role only", () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on public\.mc_auth_request_limits from public, anon, authenticated/i);
  assert.match(migration, /grant all on public\.mc_auth_request_limits to service_role/i);
  assert.match(migration, /grant execute on function public\.mc_consume_auth_rate_limit[\s\S]*to service_role/i);
  assert.match(migration, /for update/i);
});

test("phone PIN login accepts phone-PIN identities and the verified Director identity only", () => {
  assert.match(login, /identity\.identity_kind !== "phone_pin" && !isDirector/);
  assert.match(login, /account\.clinic_id === "MCA01"/);
  assert.match(login, /grant\.role === "director" && grant\.branch_id === null/);
  assert.doesNotMatch(login, /\.eq\("identity_kind", "phone_pin"\)/);
  assert.match(login, /identifier\.includes\("@"/);
});

test("the four-digit PIN and bcrypt verification remain unchanged", () => {
  assert.match(login, /!\/\^\\d\{4\}\$\//);
  assert.match(login, /bcrypt\.compare\(pin, account\.pin_hash\)/);
  assert.match(register, /bcrypt\.hash\(pin, 12\)/);
});
