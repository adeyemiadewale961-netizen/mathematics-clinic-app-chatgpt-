import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const read = (path) => readFile(fileURLToPath(new URL(path, import.meta.url)), "utf8");
const unlock = await read("../supabase/functions/clinic-staff-unlock/index.ts");
const gate = await read("../src/components/clinic/director-access-gate.tsx");
const profile = await read("../src/components/clinic/social.tsx");

test("Global Director uses the existing Clinic PIN for Lead Desk access", () => {
  assert.ok(unlock.includes('const credentialHash = account.pin_hash;'));
  assert.ok(unlock.includes('const credentialScheme = account.pin_hash_scheme;'));
  assert.ok(!unlock.includes('from("mc_user_pin_credentials")'));
  assert.ok(unlock.includes('mode === "staff" && isDirector ? "director_lead_desk_unlock_succeeded"'));
  assert.ok(unlock.includes("idle_lock_seconds: 120"));
});

test("Lead Desk guidance keeps Lead Admin credentials separate", () => {
  assert.ok(gate.includes("The Global Director uses the same Director Clinic PIN here and in the Director Management Centre."));
  assert.ok(gate.includes("Each Lead Admin uses their own account PIN."));
  assert.ok(profile.includes("No separate Lead Desk PIN is required."));
  assert.ok(!profile.includes("DirectorLeadDeskSecurity"));
});
