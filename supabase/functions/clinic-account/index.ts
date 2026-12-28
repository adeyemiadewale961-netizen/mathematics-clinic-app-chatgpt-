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

  // Only a PIN-verified device enrollment grants app account access.
  // The legacy Director link is accepted solely by clinic-pin-enroll to bootstrap
  // the first PIN; it must never act as a PIN bypass at the account gate.
  const { data: deviceIdentity, error: deviceIdentityError } = await admin
    .from("mc_clinic_auth_identities")
    .select("clinic_id, user_id, identity_kind")
    .eq("user_id", auth.user.id)
    .maybeSingle();

  if (deviceIdentityError) {
    return json({ error: "Your Clinic identity could not be checked." }, 503);
  }
  const clinicId: string | null = deviceIdentity?.clinic_id ?? null;

  if (!clinicId) return json({ account: null, status: "not_linked" });

  const { data: account, error: accountError } = await admin
    .from("mc_clinic_accounts")
    .select("clinic_id, account_role, full_name, email, phone, gender, salutation, age, academic_level, academic_track, state, country, profile_photo_url, profile_photo_drive_id, account_status")
    .eq("clinic_id", clinicId).maybeSingle();
  if (accountError) return json({ error: "Your Clinic account could not be loaded." }, 503);
  if (!account) return json({ account: null, status: "awaiting_account_review" });
  if (account.account_status !== "active") {
    return json({ account: null, status: account.account_status });
  }
  const { data: suspension, error: suspensionError } = await admin.from("mc_account_suspensions")
    .select("status,expires_at").eq("user_id", auth.user.id).maybeSingle();
  if (suspensionError) return json({ error: "Your account status could not be verified." }, 503);
  if (suspension?.status === "suspended") {
    if (!suspension.expires_at || Date.parse(suspension.expires_at) > Date.now()) {
      return json({ account: null, status: "suspended" }, 403);
    }
    const { error: expiryError } = await admin.from("mc_account_suspensions").update({
      status: "active", restored_at: new Date().toISOString(),
    }).eq("user_id", auth.user.id).eq("status", "suspended");
    if (expiryError) return json({ error: "Your expired suspension could not be cleared." }, 503);
  }

  // Role grants are separate from the account category. Return every grant
  // with its branch scope so the client never invents Director/Admin access
  // from a profile label or locally persisted role.
  const { data: roleGrants, error: roleGrantsError } = await admin
    .from("user_roles")
    .select("role, branch_id")
    .eq("user_id", auth.user.id)
    .order("role", { ascending: true });

  if (roleGrantsError) {
    return json({ error: "Your Clinic permissions could not be loaded." }, 503);
  }
  // Fail closed: an active account with no explicit authorization grant must
  // not enter the app with an empty or inferred permission set.
  if (!roleGrants || roleGrants.length === 0) {
    return json({ error: "Your Clinic access has not been assigned yet. Contact the administrator." }, 403);
  }

  // Director access remains tied to the original Director Google identity.
  // Other Clinic members may use either their phone-PIN identity or a Google
  // identity that has already passed clinic-pin-enroll with their existing PIN.
  const isDirector = clinicId === "MCA01" &&
    roleGrants.some((grant) => grant.role === "director" && grant.branch_id === null);
  if (isDirector) {
    if (deviceIdentity.identity_kind !== "google_pin" ||
        (auth.user.email ?? "").toLowerCase() !== (account.email ?? "").toLowerCase()) {
      return json({ error: "Director identity verification failed." }, 403);
    }
  } else if (!["phone_pin", "google_pin"].includes(deviceIdentity.identity_kind)) {
    return json({ error: "Use your registered phone and PIN, or a Google account linked to this Clinic account." }, 403);
  }

  let profilePhotoUrl: string | null = account.profile_photo_url ?? null;
  // Director portrait is retained in the private Supabase profile-photo bucket.
  // Prefer a short-lived signed URL for that backend object over the Google avatar.
  const storedPhotoPath = typeof account.profile_photo_drive_id === "string" &&
    account.profile_photo_drive_id.includes("/") && account.profile_photo_drive_id.endsWith("/MCA01.jpg")
      ? account.profile_photo_drive_id
      : null;
  if (storedPhotoPath) {
    const { data: signedPhoto } = await admin.storage.from("clinic-profile-photos").createSignedUrl(storedPhotoPath, 3600);
    if (signedPhoto?.signedUrl) profilePhotoUrl = signedPhoto.signedUrl;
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
      academic_track: account.academic_track,
      state: account.state,
      country: account.country,
      profile_photo_url: profilePhotoUrl,
      profile_photo_drive_id: account.profile_photo_drive_id,
    },
    role_grants: (roleGrants ?? []).map((grant) => ({
      role: grant.role,
      branch_id: grant.branch_id,
    })),
  });
});
