import { supabase } from "@/lib/auth/supabase-client";

export type SecureClinicAccount = {
  clinic_id: string;
  role: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  gender: string | null;
  salutation: string | null;
  age: number | null;
  academic_level: number | null;
  state: string | null;
  country: string | null;
  profile_photo_url: string | null;
};

export type SecureClinicRoleGrant = {
  role: "director" | "lead" | "admin" | "teacher" | "student" | "parent";
  branch_id: string | null;
};

export type SecureClinicAccountResult =
  | { status: "active"; account: SecureClinicAccount; role_grants: SecureClinicRoleGrant[] }
  | { status: "not_linked" | "awaiting_account_review" | "pending_review" | "suspended" | "archived"; account: null };

export type ClinicAuthResult =
  | { ok: true; clinic_id?: string }
  | { ok: false; error: string };

/**
 * Starts Google OAuth only. A Google session alone does not grant Clinic access;
 * the user must still pass verifyClinicPinAndEnroll before loading the account.
 */
export async function beginClinicGoogleSignIn(): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };

  const redirectTo =
    import.meta.env.VITE_SUPABASE_AUTH_REDIRECT_URL?.trim() || window.location.origin;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo },
  });
  if (error) return { ok: false, error: "Google sign-in could not be started. Please try again." };
  return { ok: true };
}

/** Verifies the four-digit PIN on the server and enrolls this authenticated device. */
export async function verifyClinicPinAndEnroll(
  clinicId: string,
  pin: string,
): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const normalizedClinicId = clinicId.trim().toUpperCase().replace(/\s+/g, "");
  if (!/^(MCS|MCT|MCP|MCA)[0-9]{2,8}$/.test(normalizedClinicId)) {
    return { ok: false, error: "Enter a valid Clinic ID." };
  }
  if (!/^\d{4}$/.test(pin)) return { ok: false, error: "The Clinic PIN must contain four digits." };

  const { data, error } = await supabase.functions.invoke("clinic-pin-enroll", {
    body: { clinic_id: normalizedClinicId, pin },
  });
  if (error || data?.ok !== true) {
    return {
      ok: false,
      error: typeof data?.error === "string"
        ? data.error
        : "Clinic sign-in could not be completed. Please try again.",
    };
  }
  return { ok: true, clinic_id: normalizedClinicId };
}

/** Loads only the account associated with the PIN-verified Supabase identity. */
export async function loadVerifiedClinicAccount(): Promise<
  | { ok: true; result: SecureClinicAccountResult }
  | { ok: false; error: string }
> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { data, error } = await supabase.functions.invoke("clinic-account", {
    body: { action: "get_my_account" },
  });
  if (error) return { ok: false, error: "Your verified Clinic account could not be loaded." };

  if (data?.status === "active" && data.account && Array.isArray(data.role_grants) && data.role_grants.length > 0) {
    const allowedRoles = new Set(["director", "lead", "admin", "teacher", "student", "parent"]);
    const validRoleGrants = data.role_grants.every((grant: unknown) => {
      if (!grant || typeof grant !== "object") return false;
      const item = grant as Record<string, unknown>;
      return allowedRoles.has(String(item.role)) &&
        (item.branch_id === null || typeof item.branch_id === "string");
    });
    if (!validRoleGrants) {
      return { ok: false, error: "The Clinic permissions response was invalid." };
    }
    return {
      ok: true,
      result: {
        status: "active",
        account: data.account as SecureClinicAccount,
        role_grants: data.role_grants as SecureClinicRoleGrant[],
      },
    };
  }
  if (
    data?.status === "not_linked" ||
    data?.status === "awaiting_account_review" ||
    data?.status === "pending_review" ||
    data?.status === "suspended" ||
    data?.status === "archived"
  ) {
    return { ok: true, result: { status: data.status, account: null } };
  }
  return { ok: false, error: "The Clinic account service returned an unexpected response." };
}

/** Restores an existing Auth session only when the server confirms a PIN-enrolled Clinic identity. */
export async function restoreClinicSession(): Promise<
  | { status: "signed_out" }
  | { status: "signed_in"; result: SecureClinicAccountResult }
  | { status: "error"; error: string }
> {
  if (!supabase) return { status: "error", error: "Secure sign-in is not configured." };

  const { data, error } = await supabase.auth.getSession();
  if (error) return { status: "error", error: "Your saved sign-in could not be checked." };
  if (!data.session) return { status: "signed_out" };

  // A persisted Google session is not sufficient by itself. The server must
  // resolve the identity through mc_clinic_auth_identities before app access.
  const account = await loadVerifiedClinicAccount();
  if (!account.ok) return { status: "error", error: account.error };
  if (account.result.status === "not_linked") {
    return { status: "error", error: "This device has not completed Clinic PIN verification." };
  }
  return { status: "signed_in", result: account.result };
}

export async function signOutClinicIdentity(): Promise<ClinicAuthResult> {
  if (!supabase) return { ok: false, error: "Secure sign-in is not configured." };
  const { error } = await supabase.auth.signOut();
  return error
    ? { ok: false, error: "Sign-out could not be completed. Please try again." }
    : { ok: true };
}
