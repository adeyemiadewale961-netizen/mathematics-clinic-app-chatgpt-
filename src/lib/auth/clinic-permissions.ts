import type { SecureClinicRoleGrant } from "@/lib/auth/clinic-auth";

export type SecureClinicRole = SecureClinicRoleGrant["role"];

/**
 * Checks an exact role-and-scope grant.
 *
 * A global grant (branch_id: null) is deliberately NOT treated as a grant
 * for every branch here. Callers must make that broader decision explicitly.
 */
export function hasExactClinicRoleGrant(
  grants: readonly SecureClinicRoleGrant[],
  role: SecureClinicRole,
  branchId: string | null,
): boolean {
  return grants.some((grant) => grant.role === role && grant.branch_id === branchId);
}

/** Checks whether the user has an explicitly global grant for this role. */
export function hasGlobalClinicRoleGrant(
  grants: readonly SecureClinicRoleGrant[],
  role: SecureClinicRole,
): boolean {
  return hasExactClinicRoleGrant(grants, role, null);
}

/** Checks whether the user has this role explicitly assigned to this branch. */
export function hasBranchClinicRoleGrant(
  grants: readonly SecureClinicRoleGrant[],
  role: SecureClinicRole,
  branchId: string,
): boolean {
  if (!branchId.trim()) return false;
  return hasExactClinicRoleGrant(grants, role, branchId);
}

/**
 * Returns a safe, deduplicated list of the roles actually present in grants.
 * This is informational only; it does not imply a permission hierarchy.
 */
export function listGrantedClinicRoles(
  grants: readonly SecureClinicRoleGrant[],
): SecureClinicRole[] {
  return [...new Set(grants.map((grant) => grant.role))];
}
