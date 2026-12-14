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
const validPin = (p: string) => /^\d{4}$/.test(p) && !/^(\d)\1{3}$/.test(p) &&
  !["0123","1234","2345","3456","4567","5678","6789","9876","8765","7654","6543","5432","4321","3210"].includes(p);
const hmac = async (value: string, secret: string) => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in as Director first." }, 401);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Director security is not configured." }, 503);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const actorId = auth.user.id;
  const hasGoogleIdentity = auth.user.app_metadata?.provider === "google" ||
    (Array.isArray(auth.user.identities) && auth.user.identities.some((item) => item.provider === "google"));
  if (!hasGoogleIdentity) return json({ error: "Sign in with the Director Google account to continue." }, 403);

  const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
    .select("clinic_id,identity_kind").eq("user_id", actorId).maybeSingle();
  if (identityError || identity?.clinic_id !== "MCA01" || identity.identity_kind !== "google_pin") {
    return json({ error: "Only the verified Director account can manage this credential." }, 403);
  }
  const { data: grant, error: grantError } = await admin.from("user_roles").select("id")
    .eq("user_id", actorId).eq("role", "director").is("branch_id", null).maybeSingle();
  if (grantError || !grant) return json({ error: "Global Director permission could not be verified." }, 403);
  const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
    .select("email,pin_hash,pin_hash_scheme,account_status").eq("clinic_id", "MCA01").maybeSingle();
  if (accountError || !account || account.account_status !== "active" ||
      (auth.user.email ?? "").trim().toLowerCase() !== (account.email ?? "").trim().toLowerCase()) {
    return json({ error: "The Director account could not be verified." }, 403);
  }

  const requireRecentVerification = () => {
    let payload: Record<string, unknown> = {};
    try {
      const encoded = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      payload = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")));
    } catch { payload = {}; }
    const nowSeconds = Math.floor(Date.now() / 1000);
    const authTime = typeof payload.auth_time === "number" ? payload.auth_time : 0;
    const amr = Array.isArray(payload.amr) ? payload.amr as Array<Record<string, unknown>> : [];
    const recentStrongAuth = amr.some((item) => (item.method === "password" || item.method === "otp" || item.method === "oauth") &&
      (typeof item.timestamp !== "number" || (nowSeconds - item.timestamp >= 0 && nowSeconds - item.timestamp <= 300)));
    return authTime > 0 && nowSeconds - authTime >= 0 && nowSeconds - authTime <= 300 && recentStrongAuth;
  };

  const rateLimit = async (action: string) => {
    const bucketHash = await hmac("director_lead_desk:" + action + ":" + actorId, service);
    const { data, error } = await admin.rpc("mc_consume_auth_rate_limit", {
      p_bucket_hash: bucketHash, p_action: action, p_max_attempts: 5, p_window_seconds: 900,
    });
    if (error || !Array.isArray(data) || typeof data[0]?.allowed !== "boolean") return json({ error: "Security rate limiting is unavailable." }, 503);
    if (!data[0].allowed) return json({ error: "Too many attempts. Wait before trying again." }, 429);
    return null;
  };
  const audit = async (action: string) => {
    const { error } = await admin.from("mc_director_security_audit").insert({ clinic_id: "MCA01", actor_user_id: actorId, action });
    return !error;
  };
  const action = typeof body.action === "string" ? body.action : "";

  if (action === "status") {
    if (!requireRecentVerification()) return json({ error: "Verify your Director account again to unlock these settings." }, 401);
    const { data: credential, error } = await admin.from("mc_user_pin_credentials").select("user_id")
      .eq("user_id", actorId).eq("credential_scope", "lead_desk").maybeSingle();
    if (error) return json({ error: "Lead Desk security status could not be loaded." }, 503);
    return json({ has_lead_desk_pin: Boolean(credential) });
  }

  if (action === "setup") {
    const limited = await rateLimit("setup");
    if (limited) return limited;
    if (!requireRecentVerification()) return json({ error: "Verify your Director Google account before setting up Lead Desk access." }, 401);
    const newPin = typeof body.new_pin === "string" ? body.new_pin : "";
    if (!validPin(newPin)) return json({ error: "Choose a less predictable four-digit Lead Desk PIN." }, 400);
    const { data: existing, error } = await admin.from("mc_user_pin_credentials").select("user_id")
      .eq("user_id", actorId).eq("credential_scope", "lead_desk").maybeSingle();
    if (error) return json({ error: "Existing Lead Desk setup could not be checked." }, 503);
    if (existing) return json({ error: "The Lead Desk PIN is already configured. Use Change or Recovery." }, 409);
    const pinHash = await bcrypt.hash(newPin, 12);
    const { error: saveError } = await admin.from("mc_user_pin_credentials").insert({
      user_id: actorId, credential_scope: "lead_desk", pin_hash: pinHash, pin_hash_scheme: "bcrypt",
      failed_attempts: 0, locked_until: null, updated_by: actorId, updated_at: new Date().toISOString(),
    });
    if (saveError) return json({ error: "The separate Lead Desk PIN could not be saved." }, 503);
    if (!await audit("director_lead_desk_pin_setup")) return json({ error: "PIN saved, but its audit record could not be written. Contact support." }, 503);
    return json({ ok: true, message: "Your separate Lead Desk PIN has been configured." });
  }

  if (action === "change_pin") {
    const limited = await rateLimit("change_pin");
    if (limited) return limited;
    if (!requireRecentVerification()) return json({ error: "Re-enter your Director login password before changing the Lead Desk PIN." }, 401);
    const newPin = typeof body.new_pin === "string" ? body.new_pin : "";
    if (!validPin(newPin)) return json({ error: "Choose a less predictable four-digit Lead Desk PIN." }, 400);
    const { data: credential, error } = await admin.from("mc_user_pin_credentials").select("pin_hash,pin_hash_scheme")
      .eq("user_id", actorId).eq("credential_scope", "lead_desk").maybeSingle();
    if (error || !credential || credential.pin_hash_scheme !== "bcrypt") return json({ error: "The separate Lead Desk PIN is not configured." }, 409);
    const pinHash = await bcrypt.hash(newPin, 12);
    const { data: updated, error: updateError } = await admin.from("mc_user_pin_credentials").update({
      pin_hash: pinHash, failed_attempts: 0, locked_until: null, updated_by: actorId, updated_at: new Date().toISOString(),
    }).eq("user_id", actorId).eq("credential_scope", "lead_desk").eq("pin_hash", credential.pin_hash).select("user_id").maybeSingle();
    if (updateError || !updated) return json({ error: "The Lead Desk PIN could not be changed. Please retry." }, 503);
    if (!await audit("director_lead_desk_pin_changed")) return json({ error: "PIN changed, but its audit record could not be written. Contact support." }, 503);
    return json({ ok: true, message: "The Lead Desk PIN has been changed." });
  }

  if (action === "recover_pin") {
    const limited = await rateLimit("recover_pin");
    if (limited) return limited;
    const newPin = typeof body.new_pin === "string" ? body.new_pin : "";
    if (!validPin(newPin)) return json({ error: "Choose a less predictable four-digit PIN." }, 400);
    if (!requireRecentVerification()) return json({ error: "Choose and verify the Director Google account before recovering this PIN." }, 401);
    if (!requireRecentVerification()) return json({ error: "Verify the Director Google account before recovering this PIN." }, 401);
    const pinHash = await bcrypt.hash(newPin, 12);
    const { error: saveError } = await admin.from("mc_user_pin_credentials").upsert({
      user_id: actorId, credential_scope: "lead_desk", pin_hash: pinHash, pin_hash_scheme: "bcrypt",
      failed_attempts: 0, locked_until: null, updated_by: actorId, updated_at: new Date().toISOString(),
    }, { onConflict: "user_id,credential_scope" });
    if (saveError) return json({ error: "The Lead Desk PIN could not be recovered." }, 503);
    if (!await audit("director_lead_desk_pin_recovered")) return json({ error: "PIN recovered, but its audit record could not be written. Contact support." }, 503);
    return json({ ok: true, message: "The Lead Desk PIN has been recovered." });
  }

  return json({ error: "Unsupported Director security action." }, 400);
});
