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

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in first." }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Solution access is not configured." }, 503);

  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user) return json({ error: "Your session has expired. Sign in again." }, 401);

  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: identity, error: identityError } = await db.from("mc_clinic_auth_identities")
    .select("clinic_id").eq("user_id", auth.user.id).maybeSingle();
  if (identityError) return json({ error: "Your Clinic account could not be verified." }, 503);
  if (!identity) return json({ error: "Link your Mathematics Clinic account before purchasing solutions." }, 403);
  const { data: clinicAccount, error: accountError } = await db.from("mc_clinic_accounts")
    .select("account_role,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
  if (accountError) return json({ error: "Your Clinic account status could not be checked." }, 503);
  if (clinicAccount?.account_status !== "active" || clinicAccount.account_role !== "student") {
    return json({ error: "Only active, approved student accounts can purchase practice solutions." }, 403);
  }
  const { data: suspension, error: suspensionError } = await db.from("mc_account_suspensions")
    .select("status,expires_at").eq("user_id", auth.user.id).maybeSingle();
  if (suspensionError) return json({ error: "Your account status could not be verified." }, 503);
  if (suspension?.status === "suspended" && (!suspension.expires_at || Date.parse(suspension.expires_at) > Date.now())) {
    return json({ error: "This account is suspended. Contact Mathematics Clinic administration." }, 403);
  }

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const questionId = typeof body.question_id === "string" ? body.question_id : "";
  const accessKind = body.access_kind;
  const videoId = typeof body.video_solution_id === "string" ? body.video_solution_id : null;
  const idempotencyKey = typeof body.idempotency_key === "string" ? body.idempotency_key.trim() : "";
  if (!questionId || (accessKind !== "written" && accessKind !== "video")
      || idempotencyKey.length < 8 || idempotencyKey.length > 200
      || (accessKind === "video" && !videoId) || (accessKind === "written" && videoId)) {
    return json({ error: "The selected solution or purchase reference is invalid." }, 400);
  }

  const { data, error } = await db.rpc("mc_purchase_solution_access", {
    p_user_id: auth.user.id,
    p_question_id: questionId,
    p_access_kind: accessKind,
    p_idempotency_key: idempotencyKey,
    p_video_solution_id: videoId,
  });
  if (error) {
    if (error.message?.includes("Insufficient coin balance")) return json({ error: "You do not have enough coins for this solution." }, 409);
    if ((error.message?.includes("not configured") || error.message?.includes("pricing has not been configured"))) return json({ error: "The written-solution price has not yet been set by the Director." }, 409);
    if (error.message?.includes("not currently released")) return json({ error: "Written solutions are not currently released." }, 409);
    if (error.message?.includes("not available")) return json({ error: "This solution is not currently available." }, 409);
    return json({ error: "The purchase could not be completed. No access was granted; please try again." }, 503);
  }
  return json(data);
});
