import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function isStaff(userId: string) {
  return (Deno.env.get("CARE_STAFF_USER_IDS") ?? "")
    .split(",").map((value) => value.trim()).filter(Boolean).includes(userId);
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "GET" && request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token || token === authorization) return json({ error: "Please sign in" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Server configuration is incomplete" }, 500);

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Please sign in" }, 401);
  const userId = auth.user.id;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: staffGrant, error: staffGrantError } = await admin.from("user_roles")
    .select("user_id").eq("user_id", userId).in("role", ["director", "admin", "lead", "lead_admin"]).is("branch_id", null).limit(1);
  if (staffGrantError) return json({ error: "Customer Care permissions could not be checked" }, 500);
  const staff = isStaff(userId) || Boolean(staffGrant?.length);
  const { data: appSettings, error: settingsError } = await admin.from("mc_app_settings")
    .select("counselor_calls_enabled,counselor_calls_provider_ready").eq("id", true).maybeSingle();
  if (settingsError) return json({ error: "Calling settings could not be checked" }, 500);
  const callsEnabled = Boolean(appSettings?.counselor_calls_enabled && appSettings?.counselor_calls_provider_ready);

  if (request.method === "GET") {
    if (staff) {
      const { data, error } = await admin.from("care_live_calls")
        .select("id,caller_user_id,status,created_at")
        .in("status", ["ringing", "answered"])
        .gt("created_at", new Date(Date.now() - 30 * 60 * 1000).toISOString())
        .order("created_at", { ascending: false }).limit(30);
      if (error) return json({ error: "Customer Care calling is unavailable" }, 500);
      return json({ staff: true, callsEnabled, calls: callsEnabled ? (data ?? []).map((call) => ({
        id: call.id, callerUserId: call.caller_user_id, status: call.status, createdAt: call.created_at,
      })) : [] });
    }
    const { data, error } = await admin.from("care_live_calls")
      .select("id,status,created_at,answered_at")
      .eq("caller_user_id", userId).in("status", ["ringing", "answered"])
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) return json({ error: "Customer Care calling is unavailable" }, 500);
    return json({ staff: false, callsEnabled, call: callsEnabled && data ? {
      id: data.id, status: data.status, createdAt: data.created_at, answeredAt: data.answered_at,
    } : null });
  }

  let body: { op?: string; id?: string };
  try { body = await request.json(); }
  catch { return json({ error: "Invalid JSON body" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "A JSON object is required" }, 400);

  if (body.op === "dial") {
    if (!callsEnabled) return json({ error: "Customer Care calling is temporarily disabled by the Director" }, 423);
    if (staff) return json({ error: "Staff accounts cannot dial themselves" }, 403);
    const { data: existing, error: lookupError } = await admin.from("care_live_calls")
      .select("id").eq("caller_user_id", userId).in("status", ["ringing", "answered"])
      .gt("created_at", new Date(Date.now() - 30 * 60 * 1000).toISOString())
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (lookupError) return json({ error: "Could not start the call" }, 500);
    if (existing) return json({ id: existing.id, alreadyActive: true });
    const id = crypto.randomUUID();
    const { error } = await admin.from("care_live_calls").insert({ id, caller_user_id: userId });
    if (error) return json({ error: "Could not start the call" }, 500);
    return json({ id, status: "ringing" }, 201);
  }

  if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) {
    return json({ error: "A valid call ID is required" }, 400);
  }

  if (body.op === "answer" || body.op === "decline") {
    if (!callsEnabled) return json({ error: "Customer Care calling is temporarily disabled by the Director" }, 423);
    if (!staff) return json({ error: "Customer Care staff access is required" }, 403);
    const patch = body.op === "answer"
      ? { status: "answered", answered_at: new Date().toISOString(), answered_by_user_id: userId }
      : { status: "declined", ended_at: new Date().toISOString() };
    const { data, error } = await admin.from("care_live_calls").update(patch)
      .eq("id", body.id).eq("status", "ringing").select("id").maybeSingle();
    if (error) return json({ error: "Could not update the call" }, 500);
    return data ? json({ ok: true, status: body.op === "answer" ? "answered" : "declined" })
      : json({ error: "This call is no longer ringing" }, 409);
  }

  if (body.op === "end") {
    if (!callsEnabled) return json({ error: "Customer Care calling is temporarily disabled by the Director" }, 423);
    const { data, error } = await admin.from("care_live_calls").update({
      status: "ended", ended_at: new Date().toISOString(),
    }).eq("id", body.id).in("status", ["ringing", "answered"])
      .or(`caller_user_id.eq.${userId},answered_by_user_id.eq.${userId}`)
      .select("id").maybeSingle();
    if (error) return json({ error: "Could not end the call" }, 500);
    return data ? json({ ok: true }) : json({ error: "You cannot end this call" }, 403);
  }

  return json({ error: "Unknown call action" }, 400);
});
