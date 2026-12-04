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

  const token = request.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in first." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Points Wallet is not configured." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const action = body.action;
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  if (action === "redeem_points") {
    const key = typeof body.idempotency_key === "string" ? body.idempotency_key.trim() : "";
    if (key.length < 8 || key.length > 200) return json({ error: "A valid request reference is required." }, 400);
    const { data, error } = await db.rpc("mc_points_redeem_for_coins", {
      p_user_id: auth.user.id,
      p_idempotency_key: key,
      p_source_type: "points_conversion",
      p_source_id: null,
    });
    if (error) {
      if (error.message?.includes("Insufficient points")) return json({ error: "You do not have enough points to convert yet." }, 409);
      return json({ error: "Points could not be converted. Please try again." }, 503);
    }
    return json(data);
  }

  if (action === "get_history") {
    const requested = Number(body.limit ?? 50);
    const limit = Number.isInteger(requested) ? Math.max(1, Math.min(requested, 100)) : 50;
    const { data, error } = await db.from("mc_points_ledger")
      .select("id, points_delta, balance_after, event_type, source_type, source_id, created_at")
      .eq("user_id", auth.user.id)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) return json({ error: "Points history could not be loaded." }, 503);
    return json({ entries: data ?? [] });
  }

  if (action === "get_balance") {
    const { data: points, error: pointsError } = await db.from("mc_points_accounts")
      .select("balance").eq("user_id", auth.user.id).maybeSingle();
    const { data: coins, error: coinsError } = await db.from("mc_coin_wallets")
      .select("balance").eq("user_id", auth.user.id).maybeSingle();
    if (pointsError || coinsError) return json({ error: "Wallet balance could not be loaded." }, 503);
    return json({ points_balance: points?.balance ?? 0, coin_balance: coins?.balance ?? 0 });
  }

  return json({ error: "Unknown Points Wallet action." }, 400);
});
