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
const phoneDigits = (value: unknown) => typeof value === "string" ? value.replace(/[^0-9]/g, "") : "";
const syntheticEmail = async (phone: string) => {
  const bytes = new TextEncoder().encode(phone);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `phone-${hash}@accounts.mathematicsclinic.invalid`;
};
const getAdmin = () => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
};
const issueSessionToken = async (admin: ReturnType<typeof getAdmin>, email: string) => {
  if (!admin) return null;
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data?.properties?.hashed_token) return null;
  return data.properties.hashed_token as string;
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const admin = getAdmin();
  if (!admin) return json({ error: "Phone sign-in is not configured." }, 503);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: "Invalid sign-in details." }, 400); }
  const phone = phoneDigits(body.phone);
  const pin = typeof body.pin === "string" ? body.pin : "";
  if (phone.length < 8 || phone.length > 15 || !/^\d{4}$/.test(pin)) {
    return json({ error: "Enter your phone number and four-digit PIN." }, 400);
  }

  const { data: account, error: accountError } = await admin
    .from("mc_clinic_accounts")
    .select("clinic_id, pin_hash, pin_hash_scheme, account_status")
    .eq("phone", phone)
    .maybeSingle();
  if (accountError) return json({ error: "Sign-in is temporarily unavailable. Please try again." }, 503);
  if (!account || account.account_status !== "active" || !account.pin_hash || account.pin_hash_scheme !== "bcrypt") {
    return json({ error: "Phone number or PIN is incorrect." }, 401);
  }

  const { data: limits, error: limitsError } = await admin
    .from("mc_clinic_pin_attempt_limits").select("locked_until").eq("clinic_id", account.clinic_id).maybeSingle();
  if (limitsError) return json({ error: "Sign-in is temporarily unavailable." }, 503);
  if (limits?.locked_until && new Date(limits.locked_until).getTime() > Date.now()) {
    return json({ error: "Too many incorrect PIN attempts. Try again after the 15-minute security lock." }, 429);
  }

  let matches = false;
  try { matches = await bcrypt.compare(pin, account.pin_hash); } catch { matches = false; }
  if (!matches) {
    const { data: lockedUntil, error: failureError } = await admin.rpc("mc_clinic_record_pin_failure", {
      p_clinic_id: account.clinic_id,
    });
    if (failureError) return json({ error: "PIN verification is temporarily unavailable." }, 503);
    await admin.from("mc_clinic_pin_security_audit").insert({
      clinic_id: account.clinic_id, action: lockedUntil ? "pin_login_locked" : "pin_verification_failed",
    });
    return json({
      error: lockedUntil ? "Too many incorrect PIN attempts. This account is locked for 15 minutes." : "Phone number or PIN is incorrect.",
    }, lockedUntil ? 429 : 401);
  }

  const { error: clearError } = await admin.rpc("mc_clinic_clear_pin_failures", { p_clinic_id: account.clinic_id });
  if (clearError) return json({ error: "PIN verified, but sign-in could not be completed. Please try again." }, 503);
  const { error: auditError } = await admin.from("mc_clinic_pin_security_audit").insert({
    clinic_id: account.clinic_id, action: "pin_login_succeeded",
  });
  if (auditError) return json({ error: "Sign-in could not be completed. Please try again." }, 503);

  const authEmail = await syntheticEmail(phone);
  const hashedToken = await issueSessionToken(admin, authEmail);
  if (!hashedToken) return json({ error: "Sign-in could not be completed. Please try again." }, 503);
  return json({ ok: true, clinic_id: account.clinic_id, hashed_token: hashedToken });
});
