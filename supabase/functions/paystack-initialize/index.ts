import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const uuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return reply({ error: "Sign in before buying coins." }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!url || !anon || !service || !secret) return reply({ error: "Payment service is not configured." }, 503);
    const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: auth, error: authError } = await authClient.auth.getUser(token);
    if (authError || !auth.user) return reply({ error: "Your sign-in session is invalid." }, 401);
    if (!auth.user.email) return reply({ error: "Add and verify an email address before purchasing coins." }, 400);
    const body = await req.json().catch(() => null) as { package?: unknown; request_id?: unknown } | null;
    if (!body || !["small", "large"].includes(String(body.package)) || !uuid(body.request_id)) {
      return reply({ error: "Choose a valid coin package and request reference." }, 400);
    }
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: prior, error: priorError } = await admin.from("mc_paystack_payments")
      .select("reference,status,authorization_url,amount_kobo,coins")
      .eq("user_id", auth.user.id).eq("request_id", body.request_id).maybeSingle();
    if (priorError) throw priorError;
    if (prior?.status === "pending" && prior.authorization_url) {
      return reply({ ok: true, reference: prior.reference, authorization_url: prior.authorization_url,
        amount_kobo: prior.amount_kobo, coins: prior.coins, reused: true });
    }
    if (prior) return reply({ error: "This purchase request has already been processed. Start a new checkout." }, 409);

    const { data: settings, error: settingsError } = await admin.from("mc_coin_wallet_settings")
      .select("currency,small_package_price_kobo,small_package_coins,large_package_price_kobo,large_package_coins,friday_promo_enabled,friday_bonus_coins_per_100")
      .eq("id", true).single();
    if (settingsError) throw settingsError;
    const small = body.package === "small";
    const amount = small ? settings.small_package_price_kobo : settings.large_package_price_kobo;
    let coins = small ? settings.small_package_coins : settings.large_package_coins;
    const lagosDay = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Lagos", weekday: "long" }).format(new Date());
    const promo = lagosDay === "Friday" && settings.friday_promo_enabled;
    if (promo) coins += Math.floor(coins / 100) * settings.friday_bonus_coins_per_100;
    if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(coins) || coins <= 0) {
      throw new Error("Coin package pricing is invalid.");
    }
    const reference = `mc_${crypto.randomUUID().replaceAll("-", "")}`;
    const { error: insertError } = await admin.from("mc_paystack_payments").insert({
      user_id: auth.user.id, request_id: body.request_id, reference,
      amount_kobo: amount, coins, currency: "NGN", status: "pending",
    });
    if (insertError) throw insertError;
    const callback = Deno.env.get("PAYSTACK_CALLBACK_URL");
    const payload: Record<string, unknown> = {
      email: auth.user.email, amount, currency: "NGN", reference,
      metadata: { user_id: auth.user.id, coins, package: body.package, app: "Mathematics Clinic" },
    };
    if (callback) payload.callback_url = callback;
    const gateway = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await gateway.json().catch(() => null);
    if (!gateway.ok || result?.status !== true || !result?.data?.authorization_url || !result?.data?.access_code) {
      await admin.from("mc_paystack_payments").update({ status: "failed", updated_at: new Date().toISOString() }).eq("reference", reference);
      return reply({ error: result?.message || "Paystack could not start checkout." }, 502);
    }
    const { error: updateError } = await admin.from("mc_paystack_payments").update({
      authorization_url: result.data.authorization_url, access_code: result.data.access_code,
      updated_at: new Date().toISOString(),
    }).eq("reference", reference).eq("status", "pending");
    if (updateError) throw updateError;
    return reply({ ok: true, reference, authorization_url: result.data.authorization_url,
      amount_kobo: amount, coins, friday_promo: promo });
  } catch (error) {
    console.error("paystack initialize:", error);
    return reply({ error: error instanceof Error ? error.message : "Checkout could not be initialized." }, 500);
  }
});