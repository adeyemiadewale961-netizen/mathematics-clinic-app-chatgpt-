import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in first." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Staff security is not configured." }, 503);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const mode = body.mode === "director" ? "director" : body.mode === "staff" ? "staff" : "";
  const method = body.method === "google" ? "google" : "pin";
  const pin = typeof body.pin === "string" ? body.pin : "";
  if (!mode || (method === "pin" && !/^\d{4}$/.test(pin))) return json({ error: "Enter your four-digit Clinic PIN." }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const actorId = auth.user.id;
  const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
    .select("clinic_id,identity_kind").eq("user_id", actorId).maybeSingle();
  if (identityError || !identity?.clinic_id) return json({ error: "Your verified Clinic account could not be found." }, 403);

  const { data: grants, error: grantsError } = await admin.from("user_roles")
    .select("role,branch_id").eq("user_id", actorId);
  if (grantsError) return json({ error: "Your staff permission could not be verified." }, 503);
  const roles = grants ?? [];
  const isDirector = identity.clinic_id === "MCA01" &&
    roles.some((grant) => grant.role === "director" && grant.branch_id === null);
  const hasGlobalLead = roles.some((grant) => grant.role === "lead" && grant.branch_id === null);
  const hasGlobalAdmin = roles.some((grant) => grant.role === "admin" && grant.branch_id === null);
  const hasBranchAdmin = roles.some((grant) => grant.role === "admin" && grant.branch_id !== null);
  if (mode === "director" && (!isDirector || identity.identity_kind !== "google_pin")) return json({ error: "Global Director permission is required." }, 403);
  if (mode === "staff" && isDirector && identity.identity_kind !== "google_pin") return json({ error: "Director identity verification failed." }, 403);
  if (mode === "staff" && !isDirector && identity.identity_kind !== "phone_pin") return json({ error: "Staff identity verification failed." }, 403);
  if (mode === "staff" && !(isDirector || hasGlobalLead || hasGlobalAdmin || hasBranchAdmin)) {
    return json({ error: "This account has no authorised Lead Desk role." }, 403);
  }

  if (method === "google") {
    if (mode !== "staff" || !isDirector || identity.identity_kind !== "google_pin") {
      return json({ error: "Google sign-in for the Lead Desk is reserved for the verified Director account." }, 403);
    }
    const googleIdentity = auth.user.app_metadata?.provider === "google" ||
      auth.user.identities?.some((item) => item.provider === "google");
    const signedAt = auth.user.last_sign_in_at ? Date.parse(auth.user.last_sign_in_at) : 0;
    if (!googleIdentity || !signedAt || Date.now() - signedAt > 5 * 60 * 1000) {
      return json({ error: "Please complete a fresh sign-in with the Director Google account, then try again." }, 401);
    }
    const { data: directorAccount, error: directorAccountError } = await admin.from("mc_clinic_accounts")
      .select("account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (directorAccountError) return json({ error: "Your Director account could not be checked." }, 503);
    if (directorAccount?.account_status !== "active") return json({ error: "Your Director Clinic account is not active." }, 403);
    const { error: clearError } = await admin.rpc("mc_clinic_clear_pin_failures", { p_clinic_id: identity.clinic_id });
    if (clearError) return json({ error: "Google verified, but the security counter could not be cleared." }, 503);
    const { error: auditError } = await admin.from("mc_clinic_pin_security_audit").insert({
      clinic_id: identity.clinic_id, actor_user_id: actorId, action: "director_lead_desk_google_unlock_succeeded",
    });
    if (auditError) return json({ error: "Google verified, but the security audit could not be saved." }, 503);
    return json({ ok: true, mode, method: "google", idle_lock_seconds: 120 });
  }

  const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
    .select("clinic_id,account_status,pin_hash,pin_hash_scheme")
    .eq("clinic_id", identity.clinic_id).maybeSingle();
  if (accountError) return json({ error: "Your Clinic PIN could not be checked." }, 503);
  if (!account || account.account_status !== "active") return json({ error: "Your Clinic account is not active." }, 403);
  let credentialHash = account.pin_hash;
  let credentialScheme = account.pin_hash_scheme;
  if (mode === "staff" && isDirector) {
    const { data: leadDeskCredential, error: leadDeskError } = await admin.from("mc_user_pin_credentials")
      .select("pin_hash,pin_hash_scheme").eq("user_id", actorId).eq("credential_scope", "lead_desk").maybeSingle();
    if (leadDeskError) return json({ error: "The separate Lead Desk PIN could not be checked." }, 503);
    credentialHash = leadDeskCredential?.pin_hash ?? null;
    credentialScheme = leadDeskCredential?.pin_hash_scheme ?? null;
    if (!credentialHash || credentialScheme !== "bcrypt") {
      return json({ error: "The Director must configure the separate Lead Desk PIN in Profile before opening this desk." }, 409);
    }
  } else if (!credentialHash || credentialScheme !== "bcrypt") {
    return json({ error: "This account needs a secure PIN setup before the desk can be unlocked." }, 409);
  }

  const { data: attempts, error: attemptsError } = await admin.from("mc_clinic_pin_attempt_limits")
    .select("locked_until").eq("clinic_id", identity.clinic_id).maybeSingle();
  if (attemptsError) return json({ error: "PIN protection is temporarily unavailable." }, 503);
  if (attempts?.locked_until && Date.parse(attempts.locked_until) > Date.now()) {
    return json({ error: "Too many incorrect PIN attempts. Try again after the security lock expires." }, 429);
  }

  let matches = false;
  try { matches = await bcrypt.compare(pin, credentialHash); } catch { matches = false; }
  if (!matches) {
    const { data: failure, error: failureError } = await admin.rpc("mc_clinic_record_pin_failure_with_alert", {
      p_clinic_id: identity.clinic_id,
      p_actor_user_id: actorId,
      p_attempted_phone: null,
      p_attempted_phone_verified: false,
    });
    if (failureError) return json({ error: "PIN verification is temporarily unavailable." }, 503);
    return json({
      error: failure?.locked_until
        ? "Too many incorrect PIN attempts. This account is temporarily locked."
        : "The PIN is incorrect. Please try again.",
    }, failure?.locked_until ? 429 : 403);
  }

  const { error: clearError } = await admin.rpc("mc_clinic_clear_pin_failures", { p_clinic_id: identity.clinic_id });
  if (clearError) return json({ error: "PIN verified, but the security counter could not be cleared." }, 503);
  const { error: auditError } = await admin.from("mc_clinic_pin_security_audit").insert({
    clinic_id: identity.clinic_id, actor_user_id: actorId, action: mode === "staff" && isDirector ? "director_lead_desk_unlock_succeeded" : "pin_login_succeeded",
  });
  if (auditError) return json({ error: "PIN verified, but the security audit could not be saved." }, 503);
  return json({ ok: true, mode, idle_lock_seconds: 15 });
});
