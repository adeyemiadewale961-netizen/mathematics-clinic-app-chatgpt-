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
const maskPhone = (value: string | null | undefined) => {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length < 7) return "***";
  return `${digits.slice(0, 3)}•••${digits.slice(-3)}`;
};
const maskEmail = (value: string | null | undefined) => {
  if (!value || !value.includes("@")) return null;
  const [local, domain] = value.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in first." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Clinic security service is not configured." }, 503);
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: identity, error: identityError } = await admin
    .from("mc_clinic_auth_identities")
    .select("clinic_id")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (identityError) return json({ error: "Your Clinic identity could not be checked." }, 503);
  if (!identity) return json({ notifications: [], status: "not_enrolled" });

  let body: Record<string, unknown> = {};
  try { body = await request.json(); } catch { /* empty body means list */ }
  const action = body.action === "mark_read" ? "mark_read" : "list";
  if (action === "mark_read") {
    const id = typeof body.notification_id === "string" ? body.notification_id : "";
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Invalid notification." }, 400);
    const { error } = await admin.from("mc_clinic_security_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", id).eq("clinic_id", identity.clinic_id).is("read_at", null);
    if (error) return json({ error: "Notification could not be updated." }, 503);
    return json({ ok: true });
  }

  const { data, error } = await admin.from("mc_clinic_security_notifications")
    .select("id, event_type, attempted_phone_masked, attempted_email_masked, failed_attempt_count, locked_until, created_at, read_at")
    .eq("clinic_id", identity.clinic_id)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) return json({ error: "Security notifications are temporarily unavailable." }, 503);
  return json({ notifications: data ?? [], clinic_id: identity.clinic_id });
});
