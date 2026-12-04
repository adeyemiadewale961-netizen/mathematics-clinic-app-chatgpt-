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
    const children = await Promise.all((data || []).map(async (child: {
      clinic_id: string; full_name: string; academic_level: number | null;
      state: string | null; linked_at: string;
    }) => {
      const { data: identity } = await admin.from("mc_clinic_auth_identities")
        .select("user_id").eq("clinic_id", child.clinic_id).limit(1).maybeSingle();
      if (!identity?.user_id) {
        return { ...child, practice_attempts: 0, completed_practices: 0, practice_score: 0, points_balance: 0, coin_balance: 0 };
      }
      const [attempts, points, coins] = await Promise.all([
        admin.from("mc_practice_attempts").select("id,score,status")
          .eq("user_id", identity.user_id),
        admin.from("mc_points_accounts").select("balance")
          .eq("user_id", identity.user_id).maybeSingle(),
        admin.from("mc_coin_wallets").select("balance")
          .eq("user_id", identity.user_id).maybeSingle(),
      ]);
      const rows = attempts.data || [];
      return {
        ...child,
        practice_attempts: rows.length,
        completed_practices: rows.filter((row: { status: string }) => row.status === "completed").length,
        practice_score: rows.reduce((sum: number, row: { score: number }) => sum + (row.score || 0), 0),
        points_balance: points.data?.balance ?? 0,
        coin_balance: coins.data?.balance ?? 0,
      };
    }));
    return json({ ok: true, children });
  }

  return json({ error: "Unsupported family-link action." }, 400);
});
