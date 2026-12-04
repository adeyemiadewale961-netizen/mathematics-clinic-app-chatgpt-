import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

// Returns only the signed-in user's Director-linked, active Clinic profile.
// PIN hashes, lockout counters, balances, and staff permissions are never returned.
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in first." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Clinic account service is not configured." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  if (body.action !== "get_my_account") return json({ error: "Unsupported action." }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  // Prefer the multi-device identity registry. Each Auth user can belong to only
  // one Clinic ID, while one Clinic ID may have several independently verified
  // device identities. Keep the older Director-linked table as a compatibility
  // path for already-reviewed accounts during the staged cutover.
  const { data: deviceIdentity, error: deviceIdentityError } = await admin
    .from("mc_clinic_auth_identities")
    .select("clinic_id, user_id")
    .eq("user_id", auth.user.id)
    .maybeSingle();

  let clinicId: string | null = deviceIdentity?.clinic_id ?? null;
  if (deviceIdentityError && deviceIdentityError.code !== "PGRST205" && deviceIdentityError.code !== "42P01") {
    return json({ error: "Your Clinic identity could not be checked." }, 503);
  }

  // If the new table exists but this user has no enrolled device identity,
  // check the immutable legacy Director link. This preserves existing reviewed
  // accounts; it does not create or enroll any new identity.
  if (!clinicId) {
    const { data: legacyLink, error: legacyLinkError } = await admin
      .from("mc_clinic_identity_links")
      .select("clinic_id, user_id")
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (legacyLinkError) return json({ error: "Your Clinic identity could not be checked." }, 503);
    clinicId = legacyLink?.clinic_id ?? null;
  }

  if (!clinicId) return json({ account: null, status: "not_linked" });

  const { data: account, error: accountError } = await admin
    .from("mc_clinic_accounts")
    .select("clinic_id, account_role, full_name, email, phone, gender, salutation, age, academic_level, state, country, profile_photo_url, account_status")
    .eq("clinic_id", clinicId).maybeSingle();
  if (accountError) return json({ error: "Your Clinic account could not be loaded." }, 503);
  if (!account) return json({ account: null, status: "awaiting_account_review" });
  if (account.account_status !== "active") {
    return json({ account: null, status: account.account_status });
  }

  return json({
    status: "active",
    account: {
      clinic_id: account.clinic_id,
      role: account.account_role,
      full_name: account.full_name,
      email: account.email,
      phone: account.phone,
      gender: account.gender,
      salutation: account.salutation,
      age: account.age,
      academic_level: account.academic_level,
      state: account.state,
      country: account.country,
      profile_photo_url: account.profile_photo_url,
    },
  });
});
