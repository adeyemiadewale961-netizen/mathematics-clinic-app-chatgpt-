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

  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Sign in to manage family links." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Family linking is not configured." }, 503);

  const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your sign-in could not be verified." }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid family-link request." }, 400); }

  if (body.action === "set_parent_phone") {
    const phone = typeof body.parent_phone === "string" ? body.parent_phone : "";
    const { data, error } = await admin.rpc("mc_set_student_parent_phone", {
      p_student_user_id: auth.user.id,
      p_parent_phone: phone,
    });
    if (error) {
      const message = error.code === "P0002" || error.code === "21000" || error.code === "22023"
        ? error.message
        : "The parent link could not be saved. Please try again.";
      return json({ error: message }, error.code === "42501" ? 403 : 400);
    }
    return json(data);
  }

  if (body.action === "get_my_parent_phone") {
    const { data, error } = await admin.rpc("mc_get_student_parent_phone", {
      p_student_user_id: auth.user.id,
    });
    if (error) return json({ error: "Your saved parent phone could not be loaded." }, 403);
    return json({ ok: true, parent_phone: data || "" });
  }

  if (body.action === "list_children") {
    const { data, error } = await admin.rpc("mc_get_parent_linked_children", {
      p_parent_user_id: auth.user.id,
    });
    if (error) return json({ error: "Your linked children could not be loaded." }, 403);
    return json({ ok: true, children: data || [] });
  }

  return json({ error: "Unsupported family-link action." }, 400);
});
