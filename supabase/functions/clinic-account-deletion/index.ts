import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const digits = (value: unknown) => typeof value === "string" ? value.replace(/\D/g, "") : "";
const validClinicId = /^(MCS|MCT|MCP|MCA)[0-9]{2,8}$/;
const requestIp = (request: Request) =>
  (request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0] || "").trim();

const rateLimitHash = async (action: string, value: string, secret: string) => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${action}:${value}`));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Account deletion service is not configured." }, 503);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const token = request.headers.get("Authorization")?.match(/^Bearer\\s+(.+)$/i)?.[1] ?? "";

  if (body.action === "list_requests" || body.action === "update_request") {
    if (!token) return json({ error: "Sign in as the Director." }, 401);
    const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: auth, error: authError } = await authClient.auth.getUser(token);
    if (authError || !auth.user) return json({ error: "Your session has expired." }, 401);
    const { data: director, error: directorError } = await admin.from("user_roles").select("user_id")
      .eq("user_id", auth.user.id).eq("role", "director").is("branch_id", null).maybeSingle();
    if (directorError || !director) return json({ error: "Only the global Director can manage deletion requests." }, 403);

    if (body.action === "list_requests") {
      const { data: rows, error: listError } = await admin.from("mc_account_deletion_requests")
        .select("id,clinic_id,request_channel,status,requested_at,reviewed_at,admin_note")
        .in("status", ["pending", "reviewing"]).order("requested_at", { ascending: true }).limit(100);
      if (listError) return json({ error: "The deletion request queue could not be loaded." }, 503);
      const clinicIds = (rows ?? []).map((row) => row.clinic_id);
      const { data: accounts, error: accountListError } = clinicIds.length
        ? await admin.from("mc_clinic_accounts").select("clinic_id,full_name,phone,email").in("clinic_id", clinicIds)
        : { data: [], error: null };
      if (accountListError) return json({ error: "Deletion request profiles could not be loaded." }, 503);
      return json({ ok: true, requests: (rows ?? []).map((row) => ({
        ...row,
        full_name: accounts?.find((account) => account.clinic_id === row.clinic_id)?.full_name ?? "Member",
        phone: accounts?.find((account) => account.clinic_id === row.clinic_id)?.phone ?? "",
        email: accounts?.find((account) => account.clinic_id === row.clinic_id)?.email ?? "",
      })) });
    }

    const requestId = typeof body.request_id === "string" ? body.request_id : "";
    const nextStatus = body.status;
    const note = typeof body.admin_note === "string" ? body.admin_note.trim().slice(0, 1000) : "";
    if (!requestId || !["reviewing", "denied"].includes(String(nextStatus))) {
      return json({ error: "Choose a valid deletion request and review action." }, 400);
    }
    const { data: updated, error: updateError } = await admin.from("mc_account_deletion_requests")
      .update({ status: nextStatus, reviewed_by: auth.user.id, reviewed_at: new Date().toISOString(), admin_note: note || null })
      .eq("id", requestId).in("status", ["pending", "reviewing"]).select("id,status").maybeSingle();
    if (updateError || !updated) return json({ error: "The deletion request could not be updated." }, 409);
    return json({ ok: true, request: updated });
  }

  if (body.action !== "request" || body.confirmation !== "DELETE MY ACCOUNT") {
    return json({ error: "Confirm the deletion request exactly as instructed." }, 400);
  }
  const pin = typeof body.pin === "string" ? body.pin : "";
  if (!/^\\d{4}$/.test(pin)) return json({ error: "Enter your existing four-digit Clinic PIN." }, 400);

  let requesterUserId: string | null = null;
  let clinicId = typeof body.clinic_id === "string" ? body.clinic_id.trim().toUpperCase().replace(/\s+/g, "") : "";
  let channel: "in_app" | "web" = "web";

  if (token) {
    const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: auth, error: authError } = await authClient.auth.getUser(token);
    if (authError || !auth.user) return json({ error: "Your sign-in has expired. Sign in again and retry." }, 401);
    requesterUserId = auth.user.id;
    channel = "in_app";
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("clinic_id").eq("user_id", requesterUserId).maybeSingle();
    if (identityError || !identity?.clinic_id) return json({ error: "Your Clinic identity could not be verified." }, 403);
    if (clinicId && clinicId !== identity.clinic_id) return json({ error: "Your Clinic identity could not be verified." }, 403);
    clinicId = identity.clinic_id;
  } else {
    if (!validClinicId.test(clinicId)) return json({ error: "Enter a valid Clinic ID and registered phone number." }, 400);
    const phone = digits(body.phone);
    if (phone.length < 8 || phone.length > 15) return json({ error: "Enter your registered phone number." }, 400);
    try {
      const identifierHash = await rateLimitHash("account_delete_request", `${clinicId}:${phone}`, service);
      const { data: identifierLimit, error: identifierError } = await admin.rpc("mc_consume_auth_rate_limit", {
        p_bucket_hash: identifierHash, p_action: "account_delete_request", p_max_attempts: 5, p_window_seconds: 900,
      });
      if (identifierError || !Array.isArray(identifierLimit) || typeof identifierLimit[0]?.allowed !== "boolean") {
        throw new Error("Rate limiting unavailable");
      }
      if (!identifierLimit[0].allowed) return json({ error: "Too many attempts. Wait 15 minutes before trying again." }, 429);
      const ip = requestIp(request);
      if (ip) {
        const ipHash = await rateLimitHash("account_delete_request_ip", ip, service);
        const { data: ipLimit, error: ipError } = await admin.rpc("mc_consume_auth_rate_limit", {
          p_bucket_hash: ipHash, p_action: "account_delete_request_ip", p_max_attempts: 30, p_window_seconds: 900,
        });
        if (ipError || !Array.isArray(ipLimit) || typeof ipLimit[0]?.allowed !== "boolean") throw new Error("IP rate limiting unavailable");
        if (!ipLimit[0].allowed) return json({ error: "Too many requests from this connection. Try again later." }, 429);
      }
    } catch {
      return json({ error: "Deletion request protection is temporarily unavailable. Try again shortly." }, 503);
    }
  }

  if (!validClinicId.test(clinicId)) return json({ error: "Your Clinic identity could not be verified." }, 403);
  const { data: account, error: accountError } = await admin.from("mc_clinic_accounts")
    .select("clinic_id, account_status, phone, pin_hash, pin_hash_scheme")
    .eq("clinic_id", clinicId).maybeSingle();
  if (accountError || !account || !["active", "suspended"].includes(account.account_status) || !account.pin_hash || account.pin_hash_scheme !== "bcrypt") {
    return json({ error: "The Clinic ID, phone number or PIN could not be verified." }, 403);
  }
  if (!token && digits(account.phone) !== digits(body.phone)) {
    return json({ error: "The Clinic ID, phone number or PIN could not be verified." }, 403);
  }
  if (clinicId === "MCA01") {
    return json({ error: "The Director account must be transferred to another verified Director before deletion can be requested." }, 409);
  }

  if (!requesterUserId) {
    const { data: identity, error: identityError } = await admin.from("mc_clinic_auth_identities")
      .select("user_id").eq("clinic_id", clinicId).limit(1).maybeSingle();
    if (identityError || !identity?.user_id) return json({ error: "The Clinic ID, phone number or PIN could not be verified." }, 403);
    requesterUserId = identity.user_id;
  }

  try {
    const accountHash = await rateLimitHash("account_delete_request_account", `${clinicId}:${requesterUserId}`, service);
    const { data: accountLimit, error: accountLimitError } = await admin.rpc("mc_consume_auth_rate_limit", {
      p_bucket_hash: accountHash, p_action: "account_delete_request_account", p_max_attempts: 5, p_window_seconds: 900,
    });
    if (accountLimitError || !Array.isArray(accountLimit) || typeof accountLimit[0]?.allowed !== "boolean") {
      throw new Error("Account rate limiting unavailable");
    }
    if (!accountLimit[0].allowed) return json({ error: "Too many deletion verification attempts. Wait 15 minutes and try again." }, 429);
  } catch {
    return json({ error: "Deletion request protection is temporarily unavailable. Try again shortly." }, 503);
  }

  try {
    const accountHash = await rateLimitHash("account_delete_request_account", `${clinicId}:${requesterUserId}`, service);
    const { data: accountLimit, error: accountLimitError } = await admin.rpc("mc_consume_auth_rate_limit", {
      p_bucket_hash: accountHash, p_action: "account_delete_request_account", p_max_attempts: 5, p_window_seconds: 900,
    });
    if (accountLimitError || !Array.isArray(accountLimit) || typeof accountLimit[0]?.allowed !== "boolean") {
      throw new Error("Account rate limiting unavailable");
    }
    if (!accountLimit[0].allowed) return json({ error: "Too many deletion verification attempts. Wait 15 minutes and try again." }, 429);
  } catch {
    return json({ error: "Deletion request protection is temporarily unavailable. Try again shortly." }, 503);
  }

  let pinMatches = false;
  try { pinMatches = await bcrypt.compare(pin, account.pin_hash); } catch { pinMatches = false; }
  if (!pinMatches) {
    const { error: failureError } = await admin.rpc("mc_clinic_record_pin_failure", { p_clinic_id: clinicId });
    if (failureError) return json({ error: "PIN verification is temporarily unavailable." }, 503);
    return json({ error: "The Clinic ID, phone number or PIN could not be verified." }, 403);
  }
  const { error: clearError } = await admin.rpc("mc_clinic_clear_pin_failures", { p_clinic_id: clinicId });
  if (clearError) return json({ error: "Your PIN was verified, but the request could not be saved. Try again." }, 503);

  const { data: existing, error: existingError } = await admin.from("mc_account_deletion_requests")
    .select("id,status").eq("clinic_id", clinicId).in("status", ["pending", "reviewing"]).maybeSingle();
  if (existingError) return json({ error: "The deletion request could not be checked. Try again." }, 503);
  if (existing) return json({ ok: true, request_id: existing.id, status: existing.status, duplicate: true });

  const { data: created, error: insertError } = await admin.from("mc_account_deletion_requests")
    .insert({ clinic_id: clinicId, requester_user_id: requesterUserId, request_channel: channel, status: "pending" })
    .select("id,status").single();
  if (insertError) {
    if (insertError.code === "23505") {
      const { data: raced } = await admin.from("mc_account_deletion_requests")
        .select("id,status").eq("clinic_id", clinicId).in("status", ["pending", "reviewing"]).maybeSingle();
      if (raced) return json({ ok: true, request_id: raced.id, status: raced.status, duplicate: true });
    }
    return json({ error: "Your deletion request could not be saved. Try again later." }, 503);
  }

  return json({
    ok: true,
    request_id: created.id,
    status: created.status,
    message: "Your deletion request has been received for review. Your account remains active until the review and deletion process is completed.",
  });
});
