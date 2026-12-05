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
  const identifier = typeof body.phone === "string" ? body.phone.trim() : "";
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
  const phone = phoneDigits(identifier);
  const pin = typeof body.pin === "string" ? body.pin : "";
  const clinicId = typeof body.clinic_id === "string" ? body.clinic_id.trim().toUpperCase().replace(/\s+/g, "") : "";
  if ((!clinicId && !isEmail && (phone.length < 8 || phone.length > 15)) || !/^\d{4}$/.test(pin)) {
    return json({ error: "Enter your phone number or Clinic ID and four-digit PIN." }, 400);
  }
  if (clinicId && !/^[A-Z]{2,5}\d{1,12}$/.test(clinicId)) {
    return json({ error: "Enter a valid Clinic ID." }, 400);
  }

  let accountQuery = admin
    .from("mc_clinic_accounts")
    .select("clinic_id, pin_hash, pin_hash_scheme, account_status")
    .eq("account_status", "active");
  if (clinicId) accountQuery = accountQuery.eq("clinic_id", clinicId);
  else if (isEmail) accountQuery = accountQuery.ilike("email", identifier);
  else accountQuery = accountQuery.in("phone", [phone, `+${phone}`]);
  const { data: accounts, error: accountError } = await accountQuery.limit(20);
  if (accountError) return json({ error: "Sign-in is temporarily unavailable. Please try again." }, 503);
  if (!accounts?.length) return json({ error: "Phone number or PIN is incorrect." }, 401);

  const matches: typeof accounts = [];
  for (const account of accounts) {
    if (!account.pin_hash || account.pin_hash_scheme !== "bcrypt") continue;
    const { data: limits, error: limitsError } = await admin
      .from("mc_clinic_pin_attempt_limits")
      .select("locked_until")
      .eq("clinic_id", account.clinic_id)
      .maybeSingle();
    if (limitsError) return json({ error: "Sign-in is temporarily unavailable." }, 503);
    if (limits?.locked_until && new Date(limits.locked_until).getTime() > Date.now()) continue;
    try {
      if (await bcrypt.compare(pin, account.pin_hash)) matches.push(account);
    } catch {
      // Treat malformed hashes as non-matches; never expose hash details.
    }
  }

  if (matches.length > 1) {
    return json({
      error: "More than one account uses this phone number and PIN. Enter the person's Clinic ID with the PIN to choose the correct account.",
      needs_clinic_id: true,
    }, 409);
  }
  if (matches.length === 0) {
    // Apply the existing account lockout to every active account on this shared
    // phone so repeated guesses cannot evade throttling by changing account.
    for (const account of accounts) {
      await admin.rpc("mc_clinic_record_pin_failure", { p_clinic_id: account.clinic_id });
      await admin.from("mc_clinic_pin_security_audit").insert({
        clinic_id: account.clinic_id, action: "pin_verification_failed",
      });
    }
    return json({ error: "Phone number or PIN is incorrect." }, 401);
  }

  const account = matches[0];
  const { error: clearError } = await admin.rpc("mc_clinic_clear_pin_failures", { p_clinic_id: account.clinic_id });
  if (clearError) return json({ error: "PIN verified, but sign-in could not be completed. Please try again." }, 503);
  const { data: identity, error: identityError } = await admin
    .from("mc_clinic_auth_identities")
    .select("user_id")
    .eq("clinic_id", account.clinic_id)
    .limit(1)
    .maybeSingle();
  if (identityError || !identity?.user_id) {
    return json({ error: "This account's secure sign-in identity is not available yet." }, 403);
  }
  const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(identity.user_id);
  const authEmail = authUser?.user?.email;
  if (authUserError || !authEmail) return json({ error: "Sign-in could not be completed. Please contact support." }, 503);

  const { error: auditError } = await admin.from("mc_clinic_pin_security_audit").insert({
    clinic_id: account.clinic_id, actor_user_id: identity.user_id, action: "pin_login_succeeded",
  });
  if (auditError) return json({ error: "Sign-in could not be completed. Please try again." }, 503);

  const hashedToken = await issueSessionToken(admin, authEmail);
  if (!hashedToken) return json({ error: "Sign-in could not be completed. Please try again." }, 503);
  return json({ ok: true, clinic_id: account.clinic_id, hashed_token: hashedToken });
});
