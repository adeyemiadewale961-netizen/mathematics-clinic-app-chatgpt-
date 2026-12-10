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
  academic_track: "Science" | "Commercial" | "Arts" | null;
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
  const validRoles = ["student", "teacher", "parent", "lead"];
  const validGenders = ["Male", "Female"];
  const validTitles = ["Mr", "Miss", "Mrs"];
  const nullableString = (value: unknown) => value === null || typeof value === "string";
  const validAdultTitle =
    (account?.role === "parent" || account?.role === "teacher")
      ? validTitles.includes(account?.salutation)
      : account?.role === "student"
        ? account?.salutation === null
        : account?.role === "lead"
          ? account?.salutation === null || validTitles.includes(account?.salutation)
          : false;
  if (
    data?.status !== "active" || !account ||
    typeof account.clinic_id !== "string" ||
    typeof account.full_name !== "string" ||
    !validRoles.includes(account.role) ||
    !validGenders.includes(account.gender) ||
    !validAdultTitle ||
    !nullableString(account.email) ||
    !nullableString(account.phone) ||
    !nullableString(account.state) ||
    !nullableString(account.country) ||
    !nullableString(account.profile_photo_url) ||
    !(account.age === null || (Number.isInteger(account.age) && account.age >= 5 && account.age <= 99)) ||
    !(account.academic_level === null || [1, 2, 3].includes(account.academic_level)) ||
    !(account.academic_track === null || ["Science", "Commercial", "Arts"].includes(account.academic_track))
  ) {
    throw new Error("The Clinic account service returned an invalid or incomplete active profile.");
  }
  return { status: "active", account: account as ClinicAccountProfile };
}
