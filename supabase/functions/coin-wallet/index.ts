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
  if (!url || !anon) return json({ error: "Coin Wallet is not configured." }, 503);

  const client = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await client.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  if (body.action !== "get_balance" && body.action !== "get_history") {
    return json({ error: "This endpoint is read-only. Wallet changes must use verified server workflows." }, 400);
  }

  if (body.action === "get_balance") {
    const { data, error } = await client.from("mc_coin_wallets").select("balance")
      .eq("user_id", auth.user.id).maybeSingle();
    if (error) return json({ error: "Coin balance could not be loaded." }, 503);
    return json({ coin_balance: data?.balance ?? 0 });
  }

  const requested = Number(body.limit ?? 50);
  const limit = Number.isInteger(requested) ? Math.max(1, Math.min(requested, 100)) : 50;
  const { data, error } = await client.from("mc_coin_ledger")
    .select("id,coin_delta,balance_after,event_type,source_type,source_id,created_at")
    .eq("user_id", auth.user.id).order("created_at", { ascending: false }).limit(limit);
  if (error) return json({ error: "Coin history could not be loaded." }, 503);
  return json({ entries: data ?? [] });
});
