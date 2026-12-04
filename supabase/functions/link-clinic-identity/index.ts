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

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in as the Director first." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Identity linking is not configured." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const clinicId = typeof body.clinic_id === "string" ? body.clinic_id.trim().toUpperCase().replace(/\s+/g, "") : "";
  const userId = typeof body.user_id === "string" ? body.user_id.trim() : "";
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!/^(MCS|MCT|MCP|MCA)[0-9]{2,8}$/.test(clinicId) || !uuid.test(userId)) {
    return json({ error: "Enter a valid Clinic ID and Supabase account ID." }, 400);
  }

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.rpc("mc_link_clinic_identity", {
    p_actor_user_id: auth.user.id,
    p_clinic_id: clinicId,
    p_user_id: userId,
  });
  if (error) {
    if (error.code === "42501") return json({ error: "Only the global Director can link Clinic IDs." }, 403);
    if (error.code === "23505") return json({ error: "That Clinic ID or Supabase account is already linked." }, 409);
    if (error.code === "22023") return json({ error: "The Clinic ID or Supabase account is invalid." }, 400);
    return json({ error: "The Clinic ID could not be linked." }, 503);
  }
  return json({ link: data }, 201);
});
