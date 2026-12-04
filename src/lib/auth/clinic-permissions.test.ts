import test from "node:test";
import assert from "node:assert/strict";
import {
  hasBranchClinicRoleGrant,
  hasExactClinicRoleGrant,
  hasGlobalClinicRoleGrant,
  listGrantedClinicRoles,
} from "./clinic-permissions.ts";
import type { SecureClinicRoleGrant } from "./clinic-auth.ts";

const grants: SecureClinicRoleGrant[] = [
  { role: "director", branch_id: null },
  { role: "admin", branch_id: "branch-a" },
  { role: "teacher", branch_id: "branch-b" },
  { role: "student", branch_id: "branch-a" },
];

test("global grants are distinguishable from branch grants", () => {
  assert.equal(hasGlobalClinicRoleGrant(grants, "director"), true);
  assert.equal(hasGlobalClinicRoleGrant(grants, "admin"), false);
  assert.equal(hasExactClinicRoleGrant(grants, "admin", "branch-a"), true);
  assert.equal(hasExactClinicRoleGrant(grants, "admin", null), false);
});

test("a branch admin cannot inherit global Director permissions", () => {
  assert.equal(hasBranchClinicRoleGrant(grants, "admin", "branch-a"), true);
  assert.equal(hasBranchClinicRoleGrant(grants, "admin", "branch-b"), false);
  assert.equal(hasGlobalClinicRoleGrant(grants, "admin"), false);
  assert.equal(hasGlobalClinicRoleGrant(grants, "director"), true);
});

test("blank branch identifiers never grant branch access", () => {
  assert.equal(hasBranchClinicRoleGrant(grants, "admin", ""), false);
  assert.equal(hasBranchClinicRoleGrant(grants, "admin", "   "), false);
});

test("role listing is deduplicated and does not invent roles", () => {
  assert.deepEqual(listGrantedClinicRoles(grants), ["director", "admin", "teacher", "student"]);
  assert.deepEqual(listGrantedClinicRoles([]), []);
});
