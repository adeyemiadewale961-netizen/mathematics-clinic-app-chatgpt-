import { createClient } from "npm:@supabase/supabase-js@2";
import { AccessToken } from "npm:livekit-server-sdk@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "POST required." }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const livekitUrl = Deno.env.get("LIVEKIT_URL") || "";
  const apiKey = Deno.env.get("LIVEKIT_API_KEY") || "";
  const apiSecret = Deno.env.get("LIVEKIT_API_SECRET") || "";
  if (!url || !anon || !service || !livekitUrl || !apiKey || !apiSecret) {
    return json({ error: "LiveKit is not connected yet. The Global Director must configure LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET as Supabase Edge Function secrets." }, 503);
  }

  const bearer = request.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!bearer) return json({ error: "Sign in to Mathematics Clinic first." }, 401);
  const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await auth.auth.getUser(bearer);
  if (authError || !authData.user) return json({ error: "Your Mathematics Clinic session could not be verified." }, 401);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const room = String(body.room || "");
  const role = String(body.role || "");
  if (!/^mc-live-\\d{8}$/.test(room)) return json({ error: "Invalid live classroom code." }, 400);
  if (role !== "host" && role !== "viewer") return json({ error: "Invalid classroom role." }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: identities, error: identityError } = await admin
    .from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", authData.user.id);
  if (identityError || !identities?.length) return json({ error: "Your account is not linked to a Mathematics Clinic member profile." }, 403);
  const clinicIds = identities.map((item: { clinic_id: string }) => item.clinic_id);
  const { data: accounts, error: accountsError } = await admin
    .from("mc_clinic_accounts").select("account_role").in("clinic_id", clinicIds);
  if (accountsError || !accounts?.length) return json({ error: "Your Mathematics Clinic member profile is not active." }, 403);

  if (role === "host") {
    const { data: globalRoles } = await admin.from("user_roles").select("role").eq("user_id", authData.user.id);
    const allowed = (globalRoles ?? []).some((item: { role: string }) =>
      ["director", "admin", "lead_admin", "lead", "manager"].includes(String(item.role).toLowerCase())
    ) || accounts.some((item: { account_role: string }) =>
      ["director", "admin", "lead_admin", "lead", "manager"].includes(String(item.account_role).toLowerCase())
    );
    if (!allowed) return json({ error: "Only an authorised Mathematics Clinic administrator can start a live classroom." }, 403);
  }

  try {
    const identity = authData.user.id.slice(0, 12) + "-" + crypto.randomUUID().slice(0, 8);
    const accessToken = new AccessToken(apiKey, apiSecret, {
      identity,
      name: String(authData.user.user_metadata?.full_name || authData.user.email || "Clinic member").slice(0, 80),
      ttl: "2h",
      metadata: JSON.stringify({ clinic_user_id: authData.user.id, role }),
    });
    accessToken.addGrant({
      roomJoin: true,
      room,
      canSubscribe: true,
      canPublish: role === "host",
      canPublishData: role === "host",
    });
    const token = await accessToken.toJwt();
    return json({
      url: livekitUrl,
      token,
      role,
      can_publish: role === "host",
      audience_mode: role === "viewer" ? "listen-only" : "host",
      participant_limit_note: "LiveKit plan limits apply across the project. The free Build plan currently allows 100 concurrent connections total.",
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not issue a live classroom token." }, 500);
  }
});
