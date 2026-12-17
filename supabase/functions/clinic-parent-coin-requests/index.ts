import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
  if (!token) return json({ error: "Sign in to manage coin requests." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Coin requests are not configured." }, 503);

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your sign-in could not be verified." }, 401);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: relationshipSettings, error: relationshipSettingsError } = await admin.from("mc_relationship_settings").select("parent_links_enabled").eq("id", true).maybeSingle();
  if (relationshipSettingsError) return json({ error: "Parent connection settings could not be checked." }, 503);
  if (relationshipSettings?.parent_links_enabled === false) return json({ error: "Parent–student connections have been temporarily disabled by the Director." }, 403);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid coin request." }, 400); }

  if (body.action === "create") {
    const amount = Number(body.requested_coins);
    const note = typeof body.note === "string" ? body.note : "";
    const { data, error } = await admin.rpc("mc_create_parent_coin_request", {
      p_student_user_id: auth.user.id, p_requested_coins: amount, p_note: note,
    });
    if (error) return json({ error: error.code === "P0002" ? error.message : "Your request could not be submitted." }, 400);
    return json(data);
  }

  if (body.action === "list_for_parent") {
    const { data, error } = await admin.rpc("mc_list_parent_coin_requests", { p_parent_user_id: auth.user.id });
    if (error) return json({ error: "Your children's coin requests could not be loaded." }, 403);
    return json({ ok: true, requests: data || [] });
  }

  if (body.action === "respond") {
    const requestId = typeof body.request_id === "string" ? body.request_id : "";
    const status = body.status === "accepted" || body.status === "acknowledged" || body.status === "declined" ? body.status : "";
    if (!requestId || !status) return json({ error: "Choose accept or decline for this request." }, 400);
    const { data, error } = await admin.rpc("mc_update_parent_coin_request", {
      p_parent_user_id: auth.user.id, p_request_id: requestId, p_status: status,
    });
    if (error) return json({ error: error.code === "P0002" ? error.message : "That request could not be updated." }, 400);
    return json(data);
  }

  if (body.action === "postpone") {
    const requestId = typeof body.request_id === "string" ? body.request_id : "";
    const minutes = Number(body.minutes);
    if (!requestId || ![15, 30, 60, 120, 360].includes(minutes)) {
      return json({ error: "Choose 15 minutes, 30 minutes, 1 hour, 2 hours, or 6 hours." }, 400);
    }
    const { data, error } = await admin.rpc("mc_postpone_parent_coin_request", {
      p_parent_user_id: auth.user.id, p_request_id: requestId, p_minutes: minutes,
    });
    if (error) return json({ error: error.code === "P0002" ? error.message : "That request could not be postponed." }, 400);
    return json(data);
  }

  if (body.action === "cancel") {
    const requestId = typeof body.request_id === "string" ? body.request_id : "";
    if (!requestId) return json({ error: "Choose a valid request." }, 400);
    const { data, error } = await admin.rpc("mc_cancel_parent_coin_request", {
      p_student_user_id: auth.user.id, p_request_id: requestId,
    });
    if (error) return json({ error: error.code === "P0002" ? error.message : "That request could not be cancelled." }, 400);
    return json(data);
  }

  return json({ error: "Unsupported coin-request action." }, 400);
});
