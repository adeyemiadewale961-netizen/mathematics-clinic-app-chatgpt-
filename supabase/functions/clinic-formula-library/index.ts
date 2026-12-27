import { createClient } from "npm:@supabase/supabase-js@2";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !anon || !service) return json({ error: "Formula Library service is not configured." }, 503);
  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in to view the Formula Library." }, 401);
  const auth = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await auth.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Your secure session has expired. Sign in again." }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
    .select("clinic_id").eq("user_id", authData.user.id).maybeSingle();
  if (identityError || !identity?.clinic_id) return json({ error: "Your Mathematics Clinic identity could not be verified." }, 403);
  const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
    .select("account_role,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
  if (accountError || !account || account.account_status !== "active" ||
      !["student","teacher","parent","lead","lead_admin","director"].includes(account.account_role)) {
    return json({ error: "An active Mathematics Clinic account is required to view formulas." }, 403);
  }
  const { data, error } = await admin.from("mc_clinic_formulas")
    .select("id,section_number,section_title,topic,subtopic,title,expression,explanation,active,show_in_banner,is_most_important,sort_order")
    .eq("active", true).order("section_number").order("sort_order");
  if (error) return json({ error: "The Formula Library could not be loaded. Please retry." }, 503);
  return json({ ok: true, formulas: data ?? [] });
});
