import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-hub-signature-256",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const adminClient = () => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  return url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
};
const rateLimitHash = async (action: string, value: string) => {
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${action}:${value}`));
  return Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, "0")).join("");
};
const consumeRateLimit = async (admin: NonNullable<ReturnType<typeof adminClient>>, action: string, value: string, max: number, seconds: number) => {
  const { data, error } = await admin.rpc("mc_consume_auth_rate_limit", { p_bucket_hash: await rateLimitHash(action, value), p_action: action, p_max_attempts: max, p_window_seconds: seconds });
  return !error && Array.isArray(data) && data[0]?.allowed === true;
};
const normalizePhone = (value: string) => {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) return `234${digits.slice(1)}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : "";
};
const phoneLookupValues = (value: string) => {
  const digits = value.replace(/\D/g, "");
  const values = new Set([value, digits, `+${digits}`]);
  if (digits.length === 11 && digits.startsWith("0")) { values.add(`234${digits.slice(1)}`); values.add(`+234${digits.slice(1)}`); }
  if (digits.length === 13 && digits.startsWith("234")) { values.add(`0${digits.slice(3)}`); values.add(`+${digits}`); }
  return [...values].filter(Boolean);
};
const sha256 = async (value: string) => {
  // HMAC prevents offline guessing of the six-digit OTP if the private table is exposed.
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret) throw new Error("Recovery signing key is unavailable.");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
};
const randomOtp = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
const graphVersion = Deno.env.get("META_GRAPH_API_VERSION") || "v27.0";
const templateName = Deno.env.get("META_WHATSAPP_TEMPLATE_NAME") || "clinic_pin_recovery_otp";
const templateLanguage = Deno.env.get("META_WHATSAPP_TEMPLATE_LANGUAGE") || "en_US";

async function sendWhatsApp(phone: string, otp: string) {
  const token = Deno.env.get("META_WHATSAPP_ACCESS_TOKEN");
  const phoneId = Deno.env.get("META_WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneId) return { ok: false, unavailable: true };
  const response = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: phone,
      type: "template",
      template: {
        name: templateName,
        language: { code: templateLanguage },
        components: [
          { type: "body", parameters: [{ type: "text", text: otp }] },
          { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: otp }] },
        ],
      },
    }),
  });
  const payload = await response.json().catch(() => ({}));
  return response.ok && Array.isArray(payload.messages) && payload.messages.length > 0
    ? { ok: true }
    : { ok: false, unavailable: false };
}

async function notifyAdmins(admin: ReturnType<typeof adminClient>, title: string, body: string, requestId: string) {
  if (!admin) return;
  const { data: grants } = await admin.from("user_roles")
    .select("user_id,role,branch_id")
    .in("role", ["director", "lead", "admin"]);
  const recipients = [...new Set((grants ?? [])
    .filter((grant: any) => grant.branch_id === null)
    .map((grant: any) => grant.user_id)
    .filter(Boolean))];
  if (!recipients.length) return;
  await admin.from("mc_notifications").insert(recipients.map((userId: string) => ({
    user_id: userId,
    category: "security",
    title,
    body,
    payload: { type: "pin_recovery", recovery_request_id: requestId },
    idempotency_key: `pin-recovery:${requestId}:${userId}`,
  })));
}

async function createAdminFallback(admin: NonNullable<ReturnType<typeof adminClient>>, account: any, phone: string, reason: string) {
  const { data: request, error } = await admin.from("mc_clinic_pin_recovery_requests").insert({
    clinic_id: account.clinic_id,
    recovery_method: "administrator",
    status: "pending",
    recovery_phone: phone || account.phone,
    delivery_status: reason === "unavailable" ? "unavailable" : "failed",
  }).select("id").single();
  if (error || !request) throw new Error("The administrator recovery request could not be recorded.");
  await admin.from("mc_clinic_pin_security_audit").insert({
    clinic_id: account.clinic_id,
    action: "admin_recovery_requested",
    recovery_request_id: request.id,
  });
  await notifyAdmins(admin, "PIN recovery needs administrator help",
    `A member (${account.clinic_id} · ${account.full_name}) could not receive a WhatsApp recovery code. Please verify their identity and assist with a secure PIN reset.`,
    request.id);
  return request.id as string;
}

async function isAdmin(admin: NonNullable<ReturnType<typeof adminClient>>, userId: string) {
  const { data } = await admin.from("user_roles").select("role,branch_id").eq("user_id", userId);
  return (data ?? []).some((r: any) => ["director", "lead", "admin"].includes(r.role) && r.branch_id === null);
}

async function handleWebhook(request: Request, admin: NonNullable<ReturnType<typeof adminClient>>) {
  const url = new URL(request.url);
  if (request.method === "GET") {
    const verifyToken = Deno.env.get("META_WHATSAPP_VERIFY_TOKEN");
    if (url.searchParams.get("hub.mode") === "subscribe" &&
        verifyToken && url.searchParams.get("hub.verify_token") === verifyToken) {
      return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
    }
    return json({ error: "Webhook verification failed." }, 403);
  }
  const raw = await request.text();
  const appSecret = Deno.env.get("META_APP_SECRET");
  const signature = request.headers.get("x-hub-signature-256") ?? "";
  if (!appSecret || !signature.startsWith("sha256=")) return json({ error: "Webhook signature is not configured." }, 401);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const expected = "sha256=" + Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
  if (expected.length !== signature.length || !crypto.subtle.timingSafeEqual) {
    // Deno WebCrypto implementations do not consistently expose timingSafeEqual.
    if (expected !== signature) return json({ error: "Invalid webhook signature." }, 401);
  } else if (expected !== signature) return json({ error: "Invalid webhook signature." }, 401);
  let payload: any;
  try { payload = JSON.parse(raw); } catch { return json({ error: "Invalid webhook payload." }, 400); }
  const statuses = (payload.entry ?? []).flatMap((entry: any) => entry.changes ?? [])
    .flatMap((change: any) => change.value?.statuses ?? []);
  for (const status of statuses) {
    if (status.status !== "failed" || !status.recipient_id) continue;
    const phone = normalizePhone(String(status.recipient_id));
    const { data: challenge } = await admin.from("mc_clinic_pin_recovery_challenges")
      .select("id,recovery_request_id,clinic_id")
      .eq("phone_e164", phone).eq("status", "sent")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!challenge) continue;
    await admin.from("mc_clinic_pin_recovery_challenges").update({ status: "failed" }).eq("id", challenge.id);
    await admin.from("mc_clinic_pin_recovery_requests").update({ delivery_status: "failed" }).eq("id", challenge.recovery_request_id);
    const { data: account } = await admin.from("mc_clinic_accounts").select("clinic_id,full_name").eq("clinic_id", challenge.clinic_id).maybeSingle();
    await admin.from("mc_clinic_pin_security_audit").insert({ clinic_id: challenge.clinic_id, action: "whatsapp_delivery_failed", recovery_request_id: challenge.recovery_request_id });
    await notifyAdmins(admin, "WhatsApp PIN recovery delivery failed",
      `WhatsApp could not deliver a PIN recovery code to ${account?.clinic_id ?? "a Clinic account"}. Please verify the member's identity and assist.`,
      challenge.recovery_request_id);
  }
  return json({ ok: true });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const admin = adminClient();
  if (!admin) return json({ error: "PIN recovery service is not configured." }, 503);
  if (request.method === "GET") return handleWebhook(request, admin);
  const path = new URL(request.url).searchParams.get("webhook");
  if (path === "1") return handleWebhook(request, admin);
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid recovery request." }, 400); }
  const action = typeof body.action === "string" ? body.action : "";

  if (action === "start_recovery") {
    const identifier = typeof body.identifier === "string" ? body.identifier.trim() : "";
    if (!identifier || identifier.length > 64) return json({ error: "Enter your registered phone number or Clinic ID." }, 400);
    if (!(await consumeRateLimit(admin, "pin_recovery_identifier", identifier.toLowerCase(), 3, 86400))) return json({ error: "Too many recovery requests. Please try again later or contact the administrator." }, 429);
    const ip = (request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0] || "").trim();
    if (ip && !(await consumeRateLimit(admin, "pin_recovery_ip", ip, 20, 3600))) return json({ error: "Too many recovery requests from this connection. Please try again later." }, 429);
    const isClinicId = /^[A-Z]{2,5}\d{1,12}$/i.test(identifier.replace(/\s+/g, ""));
    let query = admin.from("mc_clinic_accounts")
      .select("clinic_id,full_name,phone,account_role,account_status")
      .eq("account_status", "active");
    if (isClinicId) query = query.eq("clinic_id", identifier.toUpperCase().replace(/\s+/g, ""));
    else query = query.in("phone", phoneLookupValues(identifier));
    const { data: accounts, error } = await query.limit(3);
    if (error) return json({ error: "Recovery is temporarily unavailable. Please try again." }, 503);
    if (!accounts?.length) return json({ ok: true, status: "not_found" });
    if (accounts.length !== 1) return json({ error: "This phone number is shared. Enter the account's Clinic ID instead." }, 409);
    const account = accounts[0];
    if (account.clinic_id === "MCA01") { const requestId = await createAdminFallback(admin, account, account.phone ?? "", "unavailable"); return json({ ok: true, status: "administrator", request_id: requestId }); }
    const phone = normalizePhone(account.phone ?? "");
    if (!phone) { const requestId = await createAdminFallback(admin, account, account.phone ?? "", "unavailable"); return json({ ok: true, status: "administrator", request_id: requestId }); }
    const otp = randomOtp();
    const otpHash = await sha256(`${account.clinic_id}:${otp}`);
    const { data: recovery, error: recoveryError } = await admin.from("mc_clinic_pin_recovery_requests").insert({
      clinic_id: account.clinic_id,
      recovery_method: "whatsapp_otp",
      status: "pending",
      recovery_phone: account.phone,
      delivery_status: "queued",
    }).select("id").single();
    if (recoveryError || !recovery) return json({ error: "A recovery request could not be started." }, 503);
    const { data: challenge, error: challengeError } = await admin.from("mc_clinic_pin_recovery_challenges").insert({
      recovery_request_id: recovery.id,
      clinic_id: account.clinic_id,
      phone_e164: phone,
      otp_hash: otpHash,
      expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    }).select("id").single();
    if (challengeError || !challenge) return json({ error: "A recovery code could not be created." }, 503);
    await admin.from("mc_clinic_pin_security_audit").insert({ clinic_id: account.clinic_id, action: "whatsapp_recovery_requested", recovery_request_id: recovery.id });
    if (!phone) {
      await admin.from("mc_clinic_pin_recovery_challenges").update({ status: "failed" }).eq("id", challenge.id);
      const requestId = await createAdminFallback(admin, account, "", "unavailable");
      return json({ ok: true, status: "administrator", request_id: requestId });
    }
    const delivery = await sendWhatsApp(phone, otp);
    if (!delivery.ok) {
      await admin.from("mc_clinic_pin_recovery_challenges").update({ status: "failed" }).eq("id", challenge.id);
      await admin.from("mc_clinic_pin_recovery_requests").delete().eq("id", recovery.id);
      const requestId = await createAdminFallback(admin, account, account.phone ?? "", delivery.unavailable ? "unavailable" : "failed");
      return json({ ok: true, status: "administrator", request_id: requestId });
    }
    await admin.from("mc_clinic_pin_recovery_challenges").update({ status: "sent" }).eq("id", challenge.id);
    await admin.from("mc_clinic_pin_recovery_requests").update({ delivery_status: "sent" }).eq("id", recovery.id);
    return json({ ok: true, status: "otp_sent", challenge_id: challenge.id });
  }

  if (action === "fallback_to_admin") {
    const challengeId = typeof body.challenge_id === "string" ? body.challenge_id : "";
    if (!/^[0-9a-f-]{36}$/i.test(challengeId)) return json({ error: "This recovery attempt is invalid." }, 400);
    const { data: challenge } = await admin.from("mc_clinic_pin_recovery_challenges")
      .select("id,clinic_id,recovery_request_id,status").eq("id", challengeId).maybeSingle();
    if (!challenge || !["sent", "failed"].includes(challenge.status)) return json({ error: "This WhatsApp recovery attempt is no longer active." }, 409);
    await admin.from("mc_clinic_pin_recovery_challenges").update({ status: "failed" }).eq("id", challengeId).eq("status", challenge.status);
    await admin.from("mc_clinic_pin_recovery_requests").update({ delivery_status: "failed" }).eq("id", challenge.recovery_request_id);
    const { data: account } = await admin.from("mc_clinic_accounts").select("clinic_id,full_name").eq("clinic_id", challenge.clinic_id).maybeSingle();
    await admin.from("mc_clinic_pin_security_audit").insert({ clinic_id: challenge.clinic_id, action: "whatsapp_delivery_failed", recovery_request_id: challenge.recovery_request_id });
    await notifyAdmins(admin, "Member requested PIN recovery assistance",
      `A member (${account?.clinic_id ?? "Clinic account"} · ${account?.full_name ?? "name unavailable"}) did not receive the WhatsApp code and requested administrator help. Please verify their identity before resetting the PIN.`,
      challenge.recovery_request_id);
    return json({ ok: true, status: "administrator" });
  }

  if (action === "verify_otp") {
    const challengeId = typeof body.challenge_id === "string" ? body.challenge_id : "";
    const otp = typeof body.otp === "string" ? body.otp : "";
    if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{6}$/.test(otp)) return json({ error: "Enter the six-digit WhatsApp code." }, 400);
    const { data: challenge } = await admin.from("mc_clinic_pin_recovery_challenges")
      .select("clinic_id,recovery_request_id,otp_hash,status").eq("id", challengeId).maybeSingle();
    if (!challenge) return json({ error: "This recovery code is invalid or expired." }, 400);
    if (challenge.status === "failed") {
      const { data: req } = await admin.from("mc_clinic_pin_recovery_requests").select("id").eq("id", challenge.recovery_request_id).maybeSingle();
      const { data: account } = await admin.from("mc_clinic_accounts").select("clinic_id,full_name,phone").eq("clinic_id", challenge.clinic_id).maybeSingle();
      if (account && req) {
        await notifyAdmins(admin, "WhatsApp PIN recovery needs administrator help",
          `WhatsApp could not deliver a recovery code for ${account.clinic_id} · ${account.full_name}. Please verify identity and assist.`, req.id);
      }
      return json({ ok: true, status: "administrator" });
    }
    const result = await admin.rpc("mc_consume_pin_recovery_otp", {
      p_challenge_id: challengeId,
      p_candidate_hash: await sha256(`${challenge.clinic_id}:${otp}`),
    });
    if (result.error) return json({ error: "The code could not be checked. Please try again." }, 503);
    if (result.data !== "verified") return json({ error: result.data === "locked" ? "Too many attempts. Please request a new code." : "The code is incorrect or has expired." }, 400);
    await admin.from("mc_clinic_pin_recovery_requests").update({ status: "in_review" }).eq("id", challenge.recovery_request_id);
    await admin.from("mc_clinic_pin_security_audit").insert({ clinic_id: challenge.clinic_id, action: "whatsapp_otp_verified", recovery_request_id: challenge.recovery_request_id });
    return json({ ok: true, status: "verified", recovery_request_id: challenge.recovery_request_id });
  }

  if (action === "reset_after_otp") {
    const challengeId = typeof body.challenge_id === "string" ? body.challenge_id : "";
    const requestId = typeof body.recovery_request_id === "string" ? body.recovery_request_id : "";
    const newPin = typeof body.new_pin === "string" ? body.new_pin : "";
    if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^[0-9a-f-]{36}$/i.test(requestId) || !/^\d{4}$/.test(newPin)) {
      return json({ error: "Enter a new four-digit PIN." }, 400);
    }
    const { data: challenge } = await admin.from("mc_clinic_pin_recovery_challenges")
      .select("clinic_id,recovery_request_id,status,verified_at").eq("id", challengeId).maybeSingle();
    if (!challenge || challenge.status !== "verified" || challenge.recovery_request_id !== requestId ||
        !challenge.verified_at || Date.now() - Date.parse(challenge.verified_at) > 10 * 60 * 1000) {
      return json({ error: "Verify a fresh WhatsApp code before setting a new PIN." }, 403);
    }
    const { data: recoveryRequest } = await admin.from("mc_clinic_pin_recovery_requests")
      .select("id,status").eq("id", requestId).maybeSingle();
    if (!recoveryRequest || recoveryRequest.status !== "in_review") return json({ error: "This recovery request is no longer active. Please start again." }, 409);
    // Atomically consume the verified challenge before changing the credential;
    // this prevents a verified OTP from being replayed to set multiple PINs.
    const { data: consumed, error: consumeError } = await admin.from("mc_clinic_pin_recovery_challenges")
      .update({ status: "expired" }).eq("id", challengeId).eq("status", "verified").select("id").maybeSingle();
    if (consumeError || !consumed) return json({ error: "This WhatsApp code has already been used. Request a new code." }, 409);
    const hash = await bcrypt.hash(newPin, 12);
    const { error: updateError } = await admin.from("mc_clinic_accounts").update({
      pin_hash: hash, pin_hash_scheme: "bcrypt", pin_hash_updated_at: new Date().toISOString(),
      pin_failed_attempts: 0, pin_locked_until: null,
    }).eq("clinic_id", challenge.clinic_id).eq("account_status", "active");
    if (updateError) return json({ error: "Your PIN could not be reset. Please request a new recovery code." }, 503);
    await admin.from("mc_clinic_pin_recovery_requests").update({ status: "completed", resolved_at: new Date().toISOString() }).eq("id", requestId).eq("status", "in_review");
    await admin.from("mc_clinic_pin_security_audit").insert({ clinic_id: challenge.clinic_id, action: "pin_reset_by_whatsapp", recovery_request_id: requestId });
    return json({ ok: true, status: "completed" });
  }

  const authHeader = request.headers.get("Authorization") ?? "";
  const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return json({ error: "Sign in with an authorised administrator account." }, 401);
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authError } = await authClient.auth.getUser(token);
  if (authError || !auth.user || !(await isAdmin(admin, auth.user.id))) return json({ error: "Only a global Director or authorised administrator can manage recovery requests." }, 403);

  if (action === "admin_list") {
    const { data, error } = await admin.from("mc_clinic_pin_recovery_requests")
      .select("id,clinic_id,recovery_method,status,created_at,recovery_phone,delivery_status,admin_note")
      .in("status", ["pending", "in_review"]).or("recovery_method.eq.administrator,delivery_status.eq.failed,delivery_status.eq.unavailable").order("created_at", { ascending: true }).limit(100);
    if (error) return json({ error: "Recovery requests could not be loaded." }, 503);
    const rows = await Promise.all((data ?? []).map(async (row: any) => {
      const { data: account } = await admin.from("mc_clinic_accounts")
        .select("full_name,account_role,phone").eq("clinic_id", row.clinic_id).maybeSingle();
      return { ...row, full_name: account?.full_name ?? "Clinic member", account_role: account?.account_role ?? "", phone: row.recovery_phone ?? account?.phone ?? "" };
    }));
    return json({ ok: true, requests: rows });
  }

  if (action === "admin_reset_pin") {
    const requestId = typeof body.request_id === "string" ? body.request_id : "";
    const newPin = typeof body.new_pin === "string" ? body.new_pin : "";
    const note = typeof body.admin_note === "string" ? body.admin_note.slice(0, 1000) : "";
    if (!/^[0-9a-f-]{36}$/i.test(requestId) || !/^\d{4}$/.test(newPin)) return json({ error: "Enter a four-digit temporary PIN." }, 400);
    if (note.trim().length < 8) return json({ error: "Record the identity-check question and the member's answer before resetting the PIN." }, 400);
    const { data: recovery, error: recoveryError } = await admin.from("mc_clinic_pin_recovery_requests")
      .select("id,clinic_id,status,recovery_method,delivery_status").eq("id", requestId).maybeSingle();
    if (recoveryError || !recovery || !["pending", "in_review"].includes(recovery.status) || !(recovery.recovery_method === "administrator" || ["failed", "unavailable"].includes(recovery.delivery_status))) return json({ error: "This recovery request is no longer open." }, 409);
    const hash = await bcrypt.hash(newPin, 12);
    const { error: updateError } = await admin.from("mc_clinic_accounts").update({
      pin_hash: hash, pin_hash_scheme: "bcrypt", pin_hash_updated_at: new Date().toISOString(),
      pin_failed_attempts: 0, pin_locked_until: null,
    }).eq("clinic_id", recovery.clinic_id).eq("account_status", "active");
    if (updateError) return json({ error: "The account PIN could not be reset." }, 503);
    const { error: closeError } = await admin.from("mc_clinic_pin_recovery_requests").update({
      status: "completed", resolved_at: new Date().toISOString(), resolved_by: auth.user.id, admin_note: note,
    }).eq("id", requestId);
    if (closeError) return json({ error: "The PIN was reset, but the recovery request could not be closed. Contact support." }, 503);
    await admin.from("mc_clinic_pin_security_audit").insert({
      clinic_id: recovery.clinic_id, actor_user_id: auth.user.id, action: "pin_reset_by_admin", recovery_request_id: requestId,
    });
    return json({ ok: true });
  }
  return json({ error: "Unsupported recovery action." }, 400);
});
