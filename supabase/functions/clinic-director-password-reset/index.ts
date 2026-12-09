import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const rateLimitHash = async (value: string, secret: string) => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: "Enter the Director's registered email address." }, 400);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Director password setup is not configured." }, 503);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const publicClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    const bucketHash = await rateLimitHash("director_password_reset:" + email, service);
    const { data: limit, error: limitError } = await admin.rpc("mc_consume_auth_rate_limit", {
      p_bucket_hash: bucketHash,
      p_action: "director_password_reset",
      p_max_attempts: 3,
      p_window_seconds: 3600,
    });
    if (limitError || !Array.isArray(limit) || typeof limit[0]?.allowed !== "boolean") {
      return json({ error: "Password recovery protection is temporarily unavailable." }, 503);
    }
    if (!limit[0].allowed) return json({ error: "Too many password setup requests. Please try again later." }, 429);
  } catch {
    return json({ error: "Password recovery protection is temporarily unavailable." }, 503);
  }

  const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
    .select("clinic_id, email").eq("clinic_id", "MCA01").maybeSingle();
  if (accountError) return json({ error: "Director account could not be verified." }, 503);
  if (!account || (account.email ?? "").trim().toLowerCase() !== email) {
    return json({ error: "Password setup is available only for the registered Director account." }, 403);
  }

  const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
    .select("user_id, identity_kind").eq("clinic_id", "MCA01").maybeSingle();
  if (identityError || !identity?.user_id || identity.identity_kind !== "google_pin") {
    return json({ error: "Director sign-in identity could not be verified." }, 503);
  }
  const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(identity.user_id);
  if (authUserError || (authUser.user?.email ?? "").trim().toLowerCase() !== email) {
    return json({ error: "Director sign-in identity could not be verified." }, 403);
  }
  const { data: grants, error: grantsError } = await admin.from("user_roles")
    .select("role, branch_id").eq("user_id", identity.user_id);
  if (grantsError) return json({ error: "Director permissions could not be verified." }, 503);
  if (!(grants ?? []).some((grant) => grant.role === "director" && grant.branch_id === null)) {
    return json({ error: "Director permissions could not be verified." }, 403);
  }

  const { error: resetError } = await publicClient.auth.resetPasswordForEmail(email);
  if (resetError) {
    console.error("Director password setup email failed", { message: resetError.message });
    return json({ error: "The password setup email could not be sent. Check the Supabase Auth email configuration and try again." }, 503);
  }
  return json({ ok: true, message: "If the Director email is configured for password recovery, a secure password setup link has been sent." });
});
