import { supabase } from "@/lib/auth/supabase-client";

export type ClinicAccountProfile = {
  clinic_id: string;
  role: "student" | "teacher" | "parent" | "lead";
  full_name: string;
  email: string | null;
  phone: string | null;
  gender: string | null;
  salutation: "Mr" | "Miss" | "Mrs" | null;
  age: number | null;
  academic_level: 1 | 2 | 3 | null;
  state: string | null;
  country: string | null;
  profile_photo_url: string | null;
};

export type ClinicAccountResolution =
  | { status: "active"; account: ClinicAccountProfile }
  | { status: "not_linked" | "awaiting_account_review" | "pending_review" | "suspended" | "archived"; account: null };

/**
 * Ask the trusted Edge Function to resolve the account attached to the
 * authenticated Supabase user. The browser never queries the private account
 * register and never receives PIN hashes, balances, or staff permissions.
 */
export async function getMyClinicAccount(): Promise<ClinicAccountResolution> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData.session) throw new Error("Sign in with your verified account first.");
  const { data, error } = await supabase.functions.invoke("clinic-account", {
    body: { action: "get_my_account" },
  });
  if (error) throw new Error(error.message || "Your Clinic account could not be checked.");
  if (data?.status === "not_linked" || data?.status === "awaiting_account_review" ||
      data?.status === "pending_review" || data?.status === "suspended" || data?.status === "archived") {
    return { status: data.status, account: null };
  }
  const account = data?.account;
  if (data?.status !== "active" || !account || typeof account.clinic_id !== "string" ||
      typeof account.full_name !== "string" || typeof account.role !== "string") {
    throw new Error("The Clinic account service returned an invalid response.");
  }
  return { status: "active", account: account as ClinicAccountProfile };
}
