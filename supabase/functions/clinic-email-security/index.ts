import { createClient } from "npm:@supabase/supabase-js@2";
import bcrypt from "npm:bcryptjs@2.4.3";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const otp = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254;
const mask = (v: string) => { const [a,b] = v.split("@"); return (a.length < 3 ? a[0] + "***" : a.slice(0,2) + "***") + "@" + b; };
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Email security is not configured." }, 503);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
  const { data: auth } = token ? await authClient.auth.getUser(token) : { data: { user: null } };
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid email-security request." }, 400); }
  const action = String(body.action ?? "");
  const secret = service;
  const hashOtp = async (clinicId: string, code: string) => {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(clinicId + ":" + code));
    return Array.from(new Uint8Array(signed), b => b.toString(16).padStart(2, "0")).join("");
  };
  const sendEmail = async (to: string, code: string, purpose: string) => {
    const apiKey = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("RESEND_FROM_EMAIL");
    if (!apiKey || !from) return false;
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: purpose === "profile_email" ? "Verify your Mathematics Clinic email" : "Mathematics Clinic PIN reset code",
        text: "Your Mathematics Clinic verification code is " + code + ". It expires in 5 minutes. Do not share this code with anyone. If you did not request this, ignore this email." })
    });
    return response.ok;
  };
  const createChallenge = async (clinicId: string, userId: string | null, email: string, purpose: "profile_email" | "pin_recovery") => {
    const { count } = await admin.from("mc_clinic_email_challenges").select("id", { count: "exact", head: true })
      .eq("clinic_id", clinicId).eq("purpose", purpose).gt("created_at", new Date(Date.now() - 60_000).toISOString());
    if ((count ?? 0) >= 3) return { error: "Too many codes requested. Wait one minute and try again." };
    const code = otp();
    const { data, error } = await admin.from("mc_clinic_email_challenges").insert({
      clinic_id: clinicId, user_id: userId, email, purpose, otp_hash: await hashOtp(clinicId, code),
      expires_at: new Date(Date.now() + 5 * 60_000).toISOString()
    }).select("id").single();
    if (error || !data) return { error: "A verification code could not be created." };
    if (!await sendEmail(email, code, purpose)) {
      await admin.from("mc_clinic_email_challenges").delete().eq("id", data.id);
      return { error: "Email delivery is not configured or the email provider rejected the message. Please contact the Director until email delivery is enabled." };
    }
    return { id: data.id };
  };
  const createAdminRecoveryRequest = async (account: { clinic_id: string; full_name?: string | null; phone?: string | null }) => {
    const { data: existing } = await admin.from("mc_clinic_pin_recovery_requests")
      .select("id").eq("clinic_id", account.clinic_id).eq("recovery_method", "administrator")
      .in("status", ["pending", "in_review"]).limit(1).maybeSingle();
    if (existing?.id) return existing.id as string;
    const { data: request, error } = await admin.from("mc_clinic_pin_recovery_requests").insert({
      clinic_id: account.clinic_id, recovery_method: "administrator", status: "pending",
      recovery_phone: account.phone ?? null, delivery_status: "unavailable"
    }).select("id").single();
    if (error || !request) throw new Error("The administrator recovery request could not be recorded.");
    await admin.from("mc_clinic_pin_security_audit").insert({
      clinic_id: account.clinic_id, action: "admin_recovery_requested", recovery_request_id: request.id
    });
    const { data: grants } = await admin.from("user_roles").select("user_id,role,branch_id")
      .in("role", ["director", "lead", "admin"]);
    const recipients = [...new Set((grants ?? []).filter((grant: any) => grant.branch_id === null)
      .map((grant: any) => grant.user_id).filter(Boolean))];
    if (recipients.length) await admin.from("mc_notifications").insert(recipients.map((userId: string) => ({
      user_id: userId, category: "security", title: "PIN recovery needs administrator help",
      body: `A member (${account.clinic_id} · ${account.full_name ?? "name unavailable"}) has no verified recovery email. Please call them, verify their identity and assist with a secure PIN reset.`,
      payload: { type: "pin_recovery", recovery_request_id: request.id },
      idempotency_key: `pin-recovery:${request.id}:${userId}`
    })));
    return request.id as string;
  };
  const verifyCode = async (challengeId: string, code: string, purpose: string, userId?: string) => {
    if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !/^\d{6}$/.test(code)) return null;
    let q = admin.from("mc_clinic_email_challenges").select("*").eq("id", challengeId).eq("purpose", purpose).is("consumed_at", null).is("verified_at", null).gt("expires_at", new Date().toISOString()).lt("attempts", 5);
    if (userId) q = q.eq("user_id", userId);
    const { data: ch } = await q.maybeSingle();
    if (!ch) return null;
    const candidate = await hashOtp(ch.clinic_id, code);
    if (candidate !== ch.otp_hash) {
      await admin.from("mc_clinic_email_challenges").update({ attempts: Number(ch.attempts || 0) + 1 }).eq("id", ch.id);
      return null;
    }
    return ch;
  };

  if (action === "email_status") {
    if (!auth.user) return json({ error: "Sign in to view your profile email." }, 401);
    const { data: identity } = await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", auth.user.id).eq("identity_kind", "phone_pin").maybeSingle();
    if (!identity?.clinic_id) return json({ error: "Clinic account could not be verified." }, 403);
    const { data: account, error } = await admin.from("mc_clinic_accounts").select("email,email_verified_at").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (error || !account) return json({ error: "Profile email status could not be loaded." }, 503);
    return json({ ok: true, email: account.email || "", verified: Boolean(account.email_verified_at) });
  }

  if (action === "profile_email_start") {
    if (!auth.user) return json({ error: "Sign in to update your profile email." }, 401);
    const email = String(body.email ?? "").trim().toLowerCase(), pin = String(body.current_pin ?? "");
    if (!emailOk(email) || !/^\d{4}$/.test(pin)) return json({ error: "Enter a valid email address and your current four-digit login PIN." }, 400);
    const { data: identity } = await admin.from("mc_clinic_auth_identities").select("clinic_id").eq("user_id", auth.user.id).eq("identity_kind", "phone_pin").maybeSingle();
    if (!identity?.clinic_id) return json({ error: "Your Clinic account could not be verified." }, 403);
    const { data: account } = await admin.from("mc_clinic_accounts").select("pin_hash,pin_hash_scheme,account_status").eq("clinic_id", identity.clinic_id).maybeSingle();
    if (!account || account.account_status !== "active") return json({ error: "Your Clinic account is not active." }, 403);
    const valid = account.pin_hash_scheme === "bcrypt" ? await bcrypt.compare(pin, account.pin_hash) : false;
    if (!valid) return json({ error: "Your current login PIN is incorrect." }, 403);
    const { data: duplicate } = await admin.from("mc_clinic_accounts").select("clinic_id").ilike("email", email).not("email_verified_at", "is", null).neq("clinic_id", identity.clinic_id).limit(1).maybeSingle();
    if (duplicate) return json({ error: "That email address is already verified on another Clinic account." }, 409);
    const result = await createChallenge(identity.clinic_id, auth.user.id, email, "profile_email");
    if (result.error) return json({ error: result.error }, 503);
    return json({ ok: true, challenge_id: result.id, masked_email: mask(email) });
  }

  if (action === "profile_email_verify") {
    if (!auth.user) return json({ error: "Sign in to verify your profile email." }, 401);
    const ch = await verifyCode(String(body.challenge_id ?? ""), String(body.otp ?? ""), "profile_email", auth.user.id);
    if (!ch) return json({ error: "The email code is incorrect, expired or already used." }, 400);
    const { data: consumed } = await admin.from("mc_clinic_email_challenges").update({ consumed_at: new Date().toISOString(), verified_at: new Date().toISOString() }).eq("id", ch.id).is("consumed_at", null).select("id").maybeSingle();
    if (!consumed) return json({ error: "This code has already been used." }, 409);
    const { error } = await admin.from("mc_clinic_accounts").update({ email: ch.email, email_verified_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("clinic_id", ch.clinic_id).eq("account_status", "active");
    if (error) return json({ error: "Your verified email could not be saved." }, 503);

    return json({ ok: true, email: ch.email });
  }

  if (action === "recovery_start") {
    const identifier = String(body.identifier ?? "").trim();
    if (!identifier || identifier.length > 64) return json({ error: "Enter your Clinic ID or registered phone number." }, 400);
    const normal = identifier.toUpperCase().replace(/\s+/g, "");
    let q = admin.from("mc_clinic_accounts").select("clinic_id,full_name,phone,email,email_verified_at,account_status").eq("account_status", "active");
    if (/^[A-Z]{2,5}\d{1,12}$/.test(normal)) q = q.eq("clinic_id", normal);
    else { const digits = identifier.replace(/\D/g, ""); const values = [identifier, digits, "+" + digits]; if (digits.length === 11 && digits.startsWith("0")) values.push("234" + digits.slice(1), "+234" + digits.slice(1)); if (digits.length === 13 && digits.startsWith("234")) values.push("0" + digits.slice(3)); q = q.in("phone", [...new Set(values.filter(Boolean))]); }
    const { data: accounts, error } = await q.limit(2);
    if (error) return json({ error: "PIN recovery is temporarily unavailable." }, 503);
    if (!accounts?.length) return json({ ok: true, status: "not_found" });
    if (accounts.length !== 1) return json({ error: "Enter your Clinic ID because this phone number is shared." }, 409);
    const account = accounts[0];
    if (!account.email || !account.email_verified_at) {
      try {
        const requestId = await createAdminRecoveryRequest(account);
        return json({ ok: true, status: "administrator", request_id: requestId });
      } catch {
        return json({ error: "Your administrator recovery request could not be recorded. Please contact the Clinic." }, 503);
      }
    }
    const result = await createChallenge(account.clinic_id, null, account.email, "pin_recovery");
    if (result.error) return json({ error: result.error }, 503);
    return json({ ok: true, status: "otp_sent", challenge_id: result.id, masked_email: mask(account.email) });
  }

  if (action === "recovery_admin_fallback") {
    const challengeId = String(body.challenge_id ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(challengeId)) return json({ error: "This recovery attempt is invalid." }, 400);
    const { data: challenge } = await admin.from("mc_clinic_email_challenges")
      .select("id,clinic_id,purpose,consumed_at").eq("id", challengeId).eq("purpose", "pin_recovery")
      .is("consumed_at", null).maybeSingle();
    if (!challenge) return json({ error: "This email recovery attempt is no longer active." }, 409);
    const { data: account } = await admin.from("mc_clinic_accounts")
      .select("clinic_id,full_name,phone").eq("clinic_id", challenge.clinic_id).eq("account_status", "active").maybeSingle();
    if (!account) return json({ error: "The account could not be verified." }, 404);
    try {
      await createAdminRecoveryRequest(account);
      return json({ ok: true, status: "administrator" });
    } catch {
      return json({ error: "The administrator request could not be recorded." }, 503);
    }
  }

  if (action === "recovery_verify") {
    const ch = await verifyCode(String(body.challenge_id ?? ""), String(body.otp ?? ""), "pin_recovery");
    if (!ch) return json({ error: "The email code is incorrect, expired or already used." }, 400);
    const { data } = await admin.from("mc_clinic_email_challenges").update({ verified_at: new Date().toISOString() }).eq("id", ch.id).is("verified_at", null).select("id").maybeSingle();
    if (!data) return json({ error: "This code has already been used." }, 409);
    return json({ ok: true, status: "verified", challenge_id: ch.id });
  }

  if (action === "recovery_reset") {
    const challengeId = String(body.challenge_id ?? ""), newPin = String(body.new_pin ?? "");
    if (!/^\d{4}$/.test(newPin)) return json({ error: "Enter a new four-digit PIN." }, 400);
    const { data: ch } = await admin.from("mc_clinic_email_challenges").select("id,clinic_id,verified_at,consumed_at,expires_at,purpose").eq("id", challengeId).eq("purpose", "pin_recovery").maybeSingle();
    if (!ch || !ch.verified_at || ch.consumed_at || Date.now() - Date.parse(ch.verified_at) > 10 * 60_000 || Date.parse(ch.expires_at) < Date.now()) return json({ error: "Verify a fresh email code before setting a new PIN." }, 403);
    const { data: consumed } = await admin.from("mc_clinic_email_challenges").update({ consumed_at: new Date().toISOString() }).eq("id", ch.id).is("consumed_at", null).select("id").maybeSingle();
    if (!consumed) return json({ error: "This email code has already been used." }, 409);
    const { error } = await admin.from("mc_clinic_accounts").update({ pin_hash: await bcrypt.hash(newPin, 12), pin_hash_scheme: "bcrypt", pin_hash_updated_at: new Date().toISOString(), pin_failed_attempts: 0, pin_locked_until: null }).eq("clinic_id", ch.clinic_id).eq("account_status", "active");
    if (error) return json({ error: "Your PIN could not be reset." }, 503);
    await admin.from("mc_clinic_pin_security_audit").insert({ clinic_id: ch.clinic_id, action: "pin_reset_by_email" });
    return json({ ok: true, status: "completed" });
  }

  return json({ error: "Unsupported email-security action." }, 400);
});