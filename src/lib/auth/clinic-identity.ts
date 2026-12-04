import { supabase } from "@/lib/auth/supabase-client";

export type LinkedClinicIdentity = {
  clinic_id: string;
  user_id: string;
  linked_at: string;
};

/**
 * Resolve only the Clinic ID explicitly linked to the currently authenticated
 * Supabase user. RLS limits this query to the caller's own identity link.
 *
 * This deliberately does not guess a match from name, email, phone, or local
 * device data. The identity-link migration must be applied before this works.
 */
export async function getLinkedClinicIdentity(): Promise<LinkedClinicIdentity | null> {
  if (!supabase) {
    throw new Error("Secure sign-in is not configured. No local identity was assumed.");
  }

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    throw new Error("Sign in with your verified account first.");
  }

  const { data, error } = await supabase
    .from("mc_clinic_identity_links")
    .select("clinic_id, user_id, linked_at")
    .eq("user_id", authData.user.id)
    .maybeSingle();

  if (error) {
    throw new Error(
      error.code === "42P01" || error.code === "PGRST205"
        ? "Clinic account linking is not available yet. The approved Supabase migration has not been applied."
        : "Your Clinic ID link could not be checked. Please try again later.",
    );
  }

  if (!data) return null;
  if (
    typeof data.clinic_id !== "string" ||
    typeof data.user_id !== "string" ||
    typeof data.linked_at !== "string"
  ) {
    throw new Error("The Clinic account link returned invalid data.");
  }

  return data as LinkedClinicIdentity;
}

/**
 * Director-only linking is performed by the trusted Edge Function. The
 * browser supplies the verified target Auth UUID and Clinic ID; the function
 * independently verifies the caller's Director role and enforces uniqueness.
 */
export async function linkClinicIdentity(input: {
  clinicId: string;
  targetUserId: string;
}): Promise<void> {
  if (!supabase) throw new Error("Secure sign-in is not configured.");
  const clinicId = input.clinicId.trim().toUpperCase().replace(/\s+/g, "");
  const targetUserId = input.targetUserId.trim();

  if (!/^(MCS|MCT|MCP|MCA)[0-9]{2,8}$/.test(clinicId)) {
    throw new Error("Enter a valid Clinic ID.");
  }
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetUserId)
  ) {
    throw new Error("Enter the verified Supabase account ID.");
  }

  const { data, error } = await supabase.functions.invoke("link-clinic-identity", {
    body: { clinic_id: clinicId, user_id: targetUserId },
  });
  if (error) throw new Error(error.message || "The Clinic ID could not be linked.");
  if (data?.link?.ok !== true) {
    throw new Error(data?.error || "The Clinic ID link was not confirmed.");
  }
}
