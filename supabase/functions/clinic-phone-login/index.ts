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

const rateLimitHash = async (action: string, value: string) => {
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret) throw new Error("Rate-limit signing key is unavailable.");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${action}:${value}`));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
};
const requestIp = (request: Request) =>
  (request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0] || "").trim();
const consumeRateLimit = async (
  admin: ReturnType<typeof getAdmin>, action: string, value: string, maxAttempts: number, windowSeconds: number,
) => {
  if (!admin || !value) return { allowed: false, retry: 60 };
  const bucketHash = await rateLimitHash(action, value);
  const { data, error } = await admin.rpc("mc_consume_auth_rate_limit", {
    p_bucket_hash: bucketHash, p_action: action, p_max_attempts: maxAttempts, p_window_seconds: windowSeconds,
  });
  if (error || !Array.isArray(data) || typeof data[0]?.allowed !== "boolean") {
    throw new Error("Authentication rate limiting is unavailable.");
  }
  return { allowed: data[0].allowed as boolean, retry: Number(data[0].retry_after_seconds) || 0 };
};

const phoneDigits = (value: unknown) => typeof value === "string" ? value.replace(/[^0-9]/g, "") : "";
// Store and compare Nigerian numbers in local 11-digit form, while accepting
// local, 234XXXXXXXXXX and +234XXXXXXXXXX input and legacy stored variants.
const canonicalPhone = (value: unknown) => {
  const digits = phoneDigits(value);
  if (digits.length === 13 && digits.startsWith("234")) return `0${digits.slice(3)}`;
  return digits;
};
const phoneLookupValues = (value: unknown) => {
  const digits = phoneDigits(value);
  const canonical = canonicalPhone(value);
  const values = new Set<string>([digits, `+${digits}`, canonical, `+${canonical}`]);
  if (canonical.length === 11 && canonical.startsWith("0")) {
    values.add(`234${canonical.slice(1)}`);
    values.add(`+234${canonical.slice(1)}`);
  }
  return [...values].filter(Boolean);
};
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
  if (identifier.includes("@")) return json({ error: "For Director access, select Sign in with Google." }, 403);
  const phone = canonicalPhone(identifier);
  const pin = typeof body.pin === "string" ? body.pin : "";
  const clinicId = typeof body.clinic_id === "string" ? body.clinic_id.trim().toUpperCase().replace(/\s+/g, "") : "";
  if ((!phone && !clinicId) || (phone && (phone.length < 8 || phone.length > 15)) || !/^\d{4}$/.test(pin)) {
    return json({ error: "Enter your phone number or Clinic ID and four-digit PIN." }, 400);
  }
  if (clinicId && !/^[A-Z]{2,5}\d{1,12}$/.test(clinicId)) {
    return json({ error: "Enter a valid Clinic ID." }, 400);
  }


  try {
    const identifierKey = clinicId ? `${clinicId}:${phone || "clinic-id-only"}` : phone;
    const identifierLimit = await consumeRateLimit(admin, "phone_login_identifier", identifierKey, 10, 900);
    if (!identifierLimit.allowed) return json({ error: "Too many sign-in attempts. Please wait before trying again." }, 429);
    const ip = requestIp(request);
    if (ip) {
      const ipLimit = await consumeRateLimit(admin, "phone_login_ip", ip, 60, 900);
      if (!ipLimit.allowed) return json({ error: "Too many sign-in attempts from this connection. Please try again later." }, 429);
    }
  } catch {
    return json({ error: "Sign-in protection is temporarily unavailable. Please try again shortly." }, 503);
  }

  const phoneValues = phone ? phoneLookupValues(identifier) : [];
  let accountQuery = admin
    .from("mc_clinic_accounts")
    .select("clinic_id, pin_hash, pin_hash_scheme, account_status")
    .eq("account_status", "active");
  if (clinicId) accountQuery = accountQuery.eq("clinic_id", clinicId);
  if (phone) accountQuery = accountQuery.in("phone", phoneValues);
  const { data: phoneAccounts, error: phoneAccountError } = await accountQuery.limit(20);
  if (phoneAccountError) return json({ error: "Sign-in is temporarily unavailable. Please try again." }, 503);

  // A guardian's phone may identify a child only when the child explicitly
  // supplies their own Clinic ID and PIN. A shared phone alone never grants
  // access to a linked child's account.
  let guardianAccounts: typeof phoneAccounts = [];
  if (phone && clinicId) {
    const { data, error } = await admin
      .from("mc_clinic_accounts")
      .select("clinic_id, pin_hash, pin_hash_scheme, account_status")
      .eq("account_status", "active")
      .eq("clinic_id", clinicId)
      .in("parent_phone", phoneValues)
      .limit(1);
    if (error) return json({ error: "Sign-in is temporarily unavailable. Please try again." }, 503);
    guardianAccounts = data ?? [];
  }
  const accounts = [...new Map([...(phoneAccounts ?? []), ...guardianAccounts].map((account) => [account.clinic_id, account])).values()];
  if (!accounts.length) return json({ error: "Phone number or Clinic ID is incorrect. Check your account details and try again." }, 401);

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
      // Temporary safe diagnostics: never log the PIN, hash, phone, or Clinic ID.
      console.info("clinic PIN input diagnostics", {
        isString: typeof pin === "string",
        length: pin.length,
        isFourDigits: /^\\d{4}$/.test(pin),
      });
      const pinMatches = await bcrypt.compare(pin, account.pin_hash);
      console.info("clinic PIN verification result", { matches: pinMatches });
      if (pinMatches) matches.push(account);
    } catch {
      // Treat malformed hashes as non-matches; never expose hash details.
      console.warn("clinic PIN verification raised an error");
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
    return json({ error: "Wrong password. Please check your four-digit PIN and try again." }, 401);
  }

  const account = matches[0];
  const { error: clearError } = await admin.rpc("mc_clinic_clear_pin_failures", { p_clinic_id: account.clinic_id });
  if (clearError) return json({ error: "PIN verified, but sign-in could not be completed. Please try again." }, 503);
  const { data: identity, error: identityError } = await admin
    .from("mc_clinic_auth_identities")
    .select("user_id, identity_kind")
    .eq("clinic_id", account.clinic_id)
    .limit(1)
    .maybeSingle();
  if (identityError || !identity?.user_id) {
    return json({ error: "This account's secure sign-in identity is not available yet." }, 403);
  }
  const { data: grants, error: grantsError } = await admin.from("user_roles")
    .select("role, branch_id").eq("user_id", identity.user_id);
  if (grantsError) return json({ error: "Account permissions could not be verified." }, 503);
  const isDirector = account.clinic_id === "MCA01" &&
    (grants ?? []).some((grant) => grant.role === "director" && grant.branch_id === null);
  if (identity.identity_kind !== "phone_pin" && !isDirector) {
    return json({ error: "This account must sign in with its registered phone number and PIN." }, 403);
  }
  if (account.clinic_id === "MCA01" && !isDirector) {
    return json({ error: "Director access could not be verified." }, 403);
  }
  const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(identity.user_id);
  if (authUserError || !authUser?.user) return json({ error: "Sign-in could not be completed. Please contact support." }, 503);
  let authEmail = authUser.user.email;
  // Upgrade an older phone-only identity to a private synthetic email alias.
  // This keeps its existing Clinic ID, role, PIN hash and records unchanged.
  if (!authEmail) {
    const legacyEmail = await syntheticEmail(phone || clinicId);
    const { data: migrated, error: migrateError } = await admin.auth.admin.updateUserById(identity.user_id, {
      email: legacyEmail,
      email_confirm: true,
    });
    if (migrateError || !migrated.user?.email) {
      console.error("legacy phone identity email alias migration failed", { code: migrateError?.status, message: migrateError?.message });
      return json({ error: "This account could not complete its secure sign-in setup. Please try again." }, 503);
    }
    authEmail = migrated.user.email;
  }

  const { error: auditError } = await admin.from("mc_clinic_pin_security_audit").insert({
    clinic_id: account.clinic_id, actor_user_id: identity.user_id, action: "pin_login_succeeded",
  });
  if (auditError) return json({ error: "Sign-in could not be completed. Please try again." }, 503);

  const hashedToken = await issueSessionToken(admin, authEmail);
  if (!hashedToken) return json({ error: "Sign-in could not be completed. Please try again." }, 503);
  return json({ ok: true, clinic_id: account.clinic_id, hashed_token: hashedToken });
});
