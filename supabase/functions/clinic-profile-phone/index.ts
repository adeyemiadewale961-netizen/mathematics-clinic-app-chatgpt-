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

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const token = request.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to update your contact number." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Contact profile service is not configured." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
  const phone = rawPhone.replace(/[^0-9+]/g, "");
  const digits = phone.replace(/\\D/g, "");
  if (digits.length < 8 || digits.length > 15 || (phone.includes("+") && !phone.startsWith("+"))) {
    return json({ error: "Enter a valid phone number with 8 to 15 digits." }, 400);
  }

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: identity, error: identityError } = await admin
    .from("mc_clinic_auth_identities")
    .select("clinic_id")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (identityError) return json({ error: "Your Clinic identity could not be checked." }, 503);
  if (!identity?.clinic_id) return json({ error: "Complete Clinic PIN verification before updating your contact number." }, 403);

  const { data: account, error: accountError } = await admin
    .from("mc_clinic_accounts")
    .update({ phone, updated_at: new Date().toISOString() })
    .eq("clinic_id", identity.clinic_id)
    .eq("account_status", "active")
    .select("clinic_id")
    .maybeSingle();
  if (accountError) return json({ error: "Your Clinic contact number could not be saved." }, 503);
  if (!account) return json({ error: "Your active Clinic account could not be found." }, 404);

  const { error: profileError } = await admin.from("user_profiles")
    .upsert({ user_id: auth.user.id, phone }, { onConflict: "user_id" });
  if (profileError) return json({ error: "Your contact number was saved to the Clinic account, but the profile copy could not be updated. Please retry." }, 503);

  return json({ ok: true, phone });
});
