import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const edgeSource = await readFile(
  fileURLToPath(new URL("../supabase/functions/clinic-account/index.ts", import.meta.url)),
  "utf8",
);
const clientSource = await readFile(
  fileURLToPath(new URL("../src/lib/auth/clinic-auth.ts", import.meta.url)),
  "utf8",
);

test("Clinic account endpoint loads role grants for the verified Auth identity", () => {
  assert.match(edgeSource, /\.from\("user_roles"\)/);
  assert.match(edgeSource, /\.select\("role, branch_id"\)/);
  assert.match(edgeSource, /\.eq\("user_id", auth\.user\.id\)/);
  assert.match(edgeSource, /role_grants:/);
  assert.match(edgeSource, /branch_id: grant\.branch_id/);
  assert.match(edgeSource, /Your Clinic permissions could not be loaded/);
  assert.match(edgeSource, /roleGrants\.length === 0/);
  assert.match(edgeSource, /Your Clinic access has not been assigned yet/);
});

test("client requires a valid role-grant array and preserves branch scope", () => {
  assert.match(clientSource, /role_grants: SecureClinicRoleGrant\[\]/);
  assert.match(clientSource, /Array\.isArray\(data\.role_grants\) && data\.role_grants\.length > 0/);
  assert.match(clientSource, /allowedRoles\.has\(String\(item\.role\)\)/);
  assert.match(clientSource, /item\.branch_id === null \|\| typeof item\.branch_id === "string"/);
  assert.match(clientSource, /data\.role_grants as SecureClinicRoleGrant\[\]/);
});
