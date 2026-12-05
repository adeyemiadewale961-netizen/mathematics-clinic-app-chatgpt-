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
  if (!token) return json({ error: "Sign in to view the Clinic contact directory." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Clinic directory is not configured." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin
    .from("mc_clinic_accounts")
    .select("clinic_id, full_name, phone, account_role, state")
    .eq("account_status", "active")
    .not("phone", "is", null)
    .order("full_name", { ascending: true })
    .limit(2000);

  if (error) return json({ error: "The Clinic contact directory could not be loaded." }, 503);

  const contacts = (data ?? [])
    .filter((account) => typeof account.phone === "string" && account.phone.trim().length > 0)
    .map((account) => ({
      clinic_id: account.clinic_id,
      full_name: account.full_name,
      phone: account.phone,
      role: account.account_role,
      state: account.state,
    }));

  return json({ ok: true, contacts });
});
