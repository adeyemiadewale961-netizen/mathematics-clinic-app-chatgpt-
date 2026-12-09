import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const validClinicId = /^(MCS|MCT|MCP|MCA)[0-9]{2,8}$/;
const validPin = /^[0-9]{4}$/;
const genericDenied = "We could not verify this Clinic account. Check your details or contact the Clinic.";

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in with Google first." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Clinic PIN service is not configured." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  const providers = Array.isArray(auth.user.identities)
    ? auth.user.identities.map((identity) => identity.provider)
    : [];
  if (auth.user.app_metadata?.provider !== "google" && !providers.includes("google")) {
    return json({ error: "This enrollment route requires a verified Google account." }, 403);
  }
  if (!auth.user.email || !auth.user.email_confirmed_at) {
    return json({ error: "Verify your Google email before enrolling this device." }, 403);
  }

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const clinicId = typeof body.clinic_id === "string"
    ? body.clinic_id.trim().toUpperCase().replace(/\s+/g, "")
    : "";
  const pin = typeof body.pin === "string" ? body.pin : "";
  if (!validClinicId.test(clinicId) || !validPin.test(pin)) {
    return json({ error: "Enter a valid Clinic ID and four-digit PIN." }, 400);
  }

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  // Contact details are fetched only after a failed sign-in, and are
  // returned exclusively to the restricted administrator report queue.
  const getAttemptedContact = async () => {
    if (auth.user.phone_confirmed_at && auth.user.phone) {
      return { phone: auth.user.phone, verified: true };
    }
    const { data: profile } = await admin
      .from("user_profiles")
      .select("phone")
      .eq("user_id", auth.user.id)
      .maybeSingle();
    return {
      phone: typeof profile?.phone === "string" && profile.phone.trim()
        ? profile.phone.trim()
        : null,
      verified: false,
    };
  };
  const { data: account, error: accountError } = await admin
    .from("mc_clinic_accounts")
    .select("clinic_id, email, account_status, pin_hash, pin_hash_scheme")
    .eq("clinic_id", clinicId)
    .maybeSingle();
  if (accountError) return json({ error: "Clinic account verification is temporarily unavailable." }, 503);
  if (!account || account.account_status !== "active") {
    return json({ error: genericDenied }, 403);
  }
  const { data: directorGrants, error: directorGrantError } = await admin.from("user_roles")
    .select("role, branch_id").eq("user_id", auth.user.id);
  if (directorGrantError) return json({ error: "Director permission could not be verified." }, 503);
  const isDirector = clinicId === "MCA01" &&
    (directorGrants ?? []).some((grant) => grant.role === "director" && grant.branch_id === null);
  if (!isDirector) return json({ error: "Google-based Clinic enrollment is reserved for the Director." }, 403);
  if (!account.email || account.email.trim().toLowerCase() !== auth.user.email.trim().toLowerCase()) {
    // A valid Clinic ID paired with a different Google identity is also a
    // suspicious access attempt. Notify the account's already-enrolled devices.
    const attemptedContact = await getAttemptedContact();
    const { error: failureError } = await admin.rpc("mc_clinic_record_identity_mismatch_alert", {
      p_clinic_id: clinicId,
      p_actor_user_id: auth.user.id,
      p_attempted_phone: attemptedContact.phone,
      p_attempted_phone_verified: attemptedContact.verified,
    });
    if (failureError) return json({ error: "Clinic account verification is temporarily unavailable." }, 503);
    return json({ error: genericDenied }, 403);
  }

  const { data: attempts, error: attemptsError } = await admin
    .from("mc_clinic_pin_attempt_limits")
    .select("locked_until")
    .eq("clinic_id", clinicId)
    .maybeSingle();
  if (attemptsError) return json({ error: "PIN verification is temporarily unavailable." }, 503);
  if (attempts?.locked_until && new Date(attempts.locked_until).getTime() > Date.now()) {
    return json({ error: "Too many incorrect PIN attempts. Try again after the 15-minute security lock." }, 429);
  }

  let firstEnrollment = false;
  if (!account.pin_hash) {
    // A Director-approved legacy link is required to establish the account's
    // first PIN. A random Google user cannot claim an uninitialized Clinic ID.
    const { data: legacyLink, error: legacyError } = await admin
      .from("mc_clinic_identity_links")
      .select("clinic_id")
      .eq("clinic_id", clinicId)
      .eq("user_id", auth.user.id)
      .maybeSingle();
    if (legacyError) return json({ error: "Initial PIN setup is not available yet." }, 503);
    if (!legacyLink) return json({ error: "The Director must approve the first device before PIN setup." }, 403);

    const hash = await bcrypt.hash(pin, 12);
    const { data: updated, error: updateError } = await admin
      .from("mc_clinic_accounts")
      .update({ pin_hash: hash, pin_hash_scheme: "bcrypt", pin_hash_updated_at: new Date().toISOString() })
      .eq("clinic_id", clinicId)
      .is("pin_hash", null)
      .select("clinic_id")
      .maybeSingle();
    if (updateError) return json({ error: "PIN setup could not be completed. Please try again." }, 503);

    if (!updated) {
      // Another first-device request may have won the race. Verify against the
      // saved hash rather than overwriting it.
      const { data: current, error: currentError } = await admin
        .from("mc_clinic_accounts")
        .select("pin_hash, pin_hash_scheme")
        .eq("clinic_id", clinicId)
        .maybeSingle();
      if (currentError || !current?.pin_hash || current.pin_hash_scheme !== "bcrypt") {
        return json({ error: "PIN setup could not be completed. Please try again." }, 503);
      }
      if (!(await bcrypt.compare(pin, current.pin_hash))) {
        return json({ error: genericDenied }, 403);
      }
    } else {
      firstEnrollment = true;
    }
  } else {
    if (account.pin_hash_scheme !== "bcrypt") {
      return json({ error: "This account requires a secure PIN reset before device enrollment." }, 409);
    }
    let matches = false;
    try { matches = await bcrypt.compare(pin, account.pin_hash); } catch { matches = false; }
    if (!matches) {
      const attemptedContact = await getAttemptedContact();
      const { data: failure, error: failureError } = await admin.rpc("mc_clinic_record_pin_failure_with_alert", {
        p_clinic_id: clinicId,
        p_actor_user_id: auth.user.id,
        p_attempted_phone: attemptedContact.phone,
      p_attempted_phone_verified: attemptedContact.verified,
      });
      if (failureError) return json({ error: "PIN verification is temporarily unavailable." }, 503);
      const lockedUntil = failure?.locked_until ?? null;
      return json({
        error: lockedUntil
          ? "Too many incorrect PIN attempts. This account is locked for 15 minutes."
          : genericDenied,
      }, lockedUntil ? 429 : 403);
    }
  }

  const { error: clearError } = await admin.rpc("mc_clinic_clear_pin_failures", { p_clinic_id: clinicId });
  if (clearError) return json({ error: "PIN verified, but device enrollment could not be completed. Please try again." }, 503);

  // Identity insertion and audit append are one database transaction. A failed
  // audit write therefore cannot leave an enrolled device without its audit row.
  const { error: enrollmentError } = await admin.rpc("mc_clinic_enroll_device_identity", {
    p_clinic_id: clinicId,
    p_user_id: auth.user.id,
    p_identity_kind: "google_pin",
    p_audit_action: firstEnrollment ? "pin_enrollment_completed" : "device_enrolled",
  });
  if (enrollmentError) {
    if (enrollmentError.code === "23505") {
      return json({ error: "This Google account is already associated with another Clinic ID." }, 409);
    }
    if (enrollmentError.code === "22023") return json({ error: "The enrollment request is invalid." }, 400);
    return json({ error: "Device enrollment could not be completed." }, 503);
  }

  return json({
    ok: true,
    status: "active",
    clinic_id: clinicId,
    message: "Your device is securely linked to your Clinic account.",
  }, 200);
});
