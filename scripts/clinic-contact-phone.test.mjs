import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const profile = readFileSync("src/components/clinic/social.tsx", "utf8");
const auth = readFileSync("src/lib/auth/clinic-auth.ts", "utf8");
const phoneFunction = readFileSync("supabase/functions/clinic-profile-phone/index.ts", "utf8");
const directoryFunction = readFileSync("supabase/functions/clinic-directory/index.ts", "utf8");
const config = readFileSync("supabase/config.toml", "utf8");
const registration = readFileSync("supabase/functions/clinic-phone-register/index.ts", "utf8");

test("members can add and update their own callable phone number from Profile", () => {
  assert.match(profile, /Your contact phone number/);
  assert.match(profile, /updateMyClinicPhone\(contactPhone,\s*phonePassword,\s*phoneClinicPin\)/);
  assert.match(auth, /functions\.invoke\("clinic-profile-phone"/);
  assert.match(phoneFunction, /auth\.getUser\(token\)/);
  assert.match(phoneFunction, /\.eq\("user_id", auth\.user\.id\)/);
  assert.match(phoneFunction, /\.eq\("clinic_id", identity\.clinic_id\)/);
  assert.match(phoneFunction, /mc_clinic_accounts/);
  assert.match(phoneFunction, /user_profiles/);
  assert.match(phoneFunction, /\^\\\+\?\\d\{8,15\}\$/);
});

test("authenticated members can find and call active registered members", () => {
  assert.match(auth, /functions\.invoke\("clinic-directory"/);
  assert.match(profile, /getClinicDirectory\(\)/);
  assert.match(profile, /href=\{`tel:/);
  assert.match(directoryFunction, /auth\.getUser\(token\)/);
  assert.match(directoryFunction, /\.eq\("account_status", "active"\)/);
  assert.match(directoryFunction, /\.not\("phone", "is", null\)/);
  assert.match(directoryFunction, /\.from\("user_roles"\)/);
  assert.match(directoryFunction, /canCallAllMembers/);
  assert.match(directoryFunction, /staffRoles\.has/);
  assert.match(directoryFunction, /canCallAllMembers \|\| \["director", "manager", "admin", "lead", "lead_admin"\]/);
  assert.match(directoryFunction, /full_name, phone, account_role, state/);
  assert.match(profile, /Only authorized Mathematics Clinic administrators can see your number and call you/);
  assert.match(config, /\[functions\.clinic-profile-phone\]\s+verify_jwt = true/);
  assert.match(config, /\[functions\.clinic-directory\]\s+verify_jwt = true/);
});

test("new registrations require a valid phone number", () => {
  assert.match(registration, /phone/);
  assert.match(registration, /length\(.*phone|phone.*length/s);
});
